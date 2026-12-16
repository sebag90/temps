import { state, activeSlot, setActiveSlot, getEffectiveStep, getProjectedDevices, computeRoomStats } from "./state.js";
import { tempColor, fmt, thermostatIsOff, modeInfo, rssiQuality, slotSort } from "./helpers.js";
import { slotBadgeHtml, renderPlan, updateActiveHighlight } from "./plan.js";
import { sparkline, attachSparklineInteractions } from "./charts.js";

export function selectSlot(slot) {
  setActiveSlot(slot);
  updateActiveHighlight();
  if (!state) return;
  const devices = getProjectedDevices();
  const roomStats = computeRoomStats(devices);
  renderPlan(devices, roomStats);
  renderInspector(devices, roomStats);
}

export function renderInspector(devices, roomStats) {
  const panel = document.getElementById("details");
  if (!panel) return;

  if (activeSlot == null) {
    renderOverviewInspector(panel, devices, roomStats);
    return;
  }

  const device = devices.find((d) => d.slot === activeSlot);
  if (!device) {
    renderOverviewInspector(panel, devices, roomStats);
    return;
  }
  renderDetails(device, devices);
}

export function renderOverviewInspector(panel, devices, roomStats) {
  const sortedRooms = [...roomStats.values()]
    .filter((r) => r.avgTemp != null)
    .sort((a, b) => b.avgTemp - a.avgTemp);

  const stepsCount = state ? state.snapshots || 0 : 0;
  const aptHistory = [];
  for (let s = 0; s < stepsCount; s++) {
    const stepTemps = devices
      .map((d) => (d.history && d.history[s] ? d.history[s].temperature : null))
      .filter((v) => v != null);
    if (stepTemps.length) {
      const avg = stepTemps.reduce((a, b) => a + b, 0) / stepTemps.length;
      aptHistory.push({
        step: s,
        temperature: Number(avg.toFixed(2)),
        collected_at: state.timestamps ? state.timestamps[s] : null,
      });
    }
  }

  panel.innerHTML = `
    <header class="insp-head">
      <h2>Raumklima</h2>
      <p class="insp-sub">${sortedRooms.length} Räume mit Messwerten · ${devices.length} Geräte</p>
    </header>

    <ol class="room-list">
      ${sortedRooms
        .map((r) => {
          const firstSlot = r.devices[0] ? r.devices[0].slot : "";
          return `
            <li>
              <button type="button" class="room-row" data-room-slot="${firstSlot}" title="${r.name} im Grundriss wählen">
                <span class="room-dot" style="background:${tempColor(r.avgTemp)}" aria-hidden="true"></span>
                <span class="room-name">${r.name}</span>
                <span class="room-hum">${r.humidity != null ? `${fmt(r.humidity, 0)} %` : ""}</span>
                <span class="room-temp">${fmt(r.avgTemp)}°</span>
              </button>
            </li>
          `;
        })
        .join("")}
    </ol>

    <figure class="insp-chart">
      <figcaption>Ø Wohnungstemperatur <span>${aptHistory.length} Messungen</span></figcaption>
      ${sparkline(aptHistory, "temperature", null, getEffectiveStep())}
    </figure>
  `;

  panel.querySelectorAll("[data-room-slot]").forEach((row) => {
    row.addEventListener("click", () => {
      if (row.dataset.roomSlot) selectSlot(row.dataset.roomSlot);
    });
  });

  attachSparklineInteractions(panel);
}

export function renderDetails(device, allDevices) {
  const panel = document.getElementById("details");
  const off = thermostatIsOff(device);
  const isSensor = device.kind === "sensor";
  const mInfo = modeInfo(device);
  const roomTemp = device.roomTemperature != null ? device.roomTemperature : device.temperature;
  const rf = rssiQuality(device.rssi);

  const sortedSlots = [...allDevices].sort((a, b) => slotSort(a.slot) - slotSort(b.slot));
  const curIdx = sortedSlots.findIndex((d) => d.slot === device.slot);
  const prevDevice = sortedSlots[(curIdx - 1 + sortedSlots.length) % sortedSlots.length];
  const nextDevice = sortedSlots[(curIdx + 1) % sortedSlots.length];
  const prevSlot = prevDevice.slot;
  const nextSlot = nextDevice.slot;

  const histTemps = (device.history || []).map((h) => h.temperature).filter((v) => v != null);
  const minHist = histTemps.length ? Math.min(...histTemps) : null;
  const maxHist = histTemps.length ? Math.max(...histTemps) : null;

  const deltaClass = device.deltaTemp > 0 ? "up" : device.deltaTemp < 0 ? "down" : "";
  const deltaText =
    device.deltaTemp == null
      ? "±0,0°"
      : `${device.deltaTemp > 0 ? "+" : ""}${fmt(device.deltaTemp)}°`;

  const secondary = isSensor
    ? `
      <div class="duo__col">
        <span class="duo__k">Rel. Luftfeuchte</span>
        <span class="duo__v">${fmt(device.humidity, 0)}<span class="unit">%</span><span class="delta">${
          device.humidity >= 40 && device.humidity <= 60 ? "Optimal" : "Klima"
        }</span></span>
        <span class="duo__note">Komfortzone 40–60 % rF</span>
      </div>
    `
    : `
      <div class="duo__col">
        <span class="duo__k">Zieltemperatur</span>
        <span class="duo__v">${off ? "0" : fmt(device.target_temperature)}<span class="unit">°C</span></span>
        <span class="duo__note">${
          off
            ? "Thermostat ausgeschaltet"
            : device.target_temperature != null && device.target_temperature <= 6
            ? "Frostschutz aktiv"
            : `Differenz ${fmt(roomTemp - device.target_temperature)} °C${
                device.roomTemperatureSource === "sensor" ? " · Raum-Sensor" : ""
              }`
        }</span>
      </div>
    `;

  const metrics = [
    ["Betriebsmodus", mInfo.label],
    ...(isSensor
      ? []
      : [[
          "Raumtemperatur (Regelung)",
          `${fmt(roomTemp)} °C · ${device.roomTemperatureSource === "sensor" ? "Sensor" : "Thermostat"}`,
        ]]),
    [
      isSensor ? "Sensortyp" : "Soll-Vorgabe",
      isSensor ? `${device.model || "T310"} Klima` : off ? "0,0 °C (Aus)" : `${fmt(device.target_temperature)} °C`,
    ],
    [
      "Luftfeuchtigkeit",
      device.humidity != null ? `${fmt(device.humidity, 0)} % rF` : "– (nur Sensor)",
    ],
    [
      "Batteriestatus",
      device.battery != null
        ? `<span>${fmt(device.battery, 0)} %</span><span class="meter" aria-hidden="true"><i style="width:${device.battery}%;background:${device.battery >= 40 ? "var(--positive)" : "var(--warm)"}"></i></span>`
        : "Netz / k. A.",
    ],
    [
      "Funk-Signal (RSSI)",
      device.rssi != null
        ? `<span>${device.rssi} dBm</span><span class="meter" aria-hidden="true"><i style="width:${rf.pct}%;background:${rf.color}"></i></span>`
        : "–",
    ],
    ["Hardware / MAC", `${device.model || "Kasa"}${device.mac ? ` · ${device.mac.slice(-8)}` : ""}`],
  ];

  const siblings = allDevices.filter((d) => d.room === device.room && d.slot !== device.slot);

  panel.innerHTML = `
    <div class="insp-nav">
      <button type="button" class="link-btn" id="btn-back-overview"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3.5 5 8l4.5 4.5" /></svg><span>Übersicht</span></button>
      <div class="insp-nav__arrows">
        <button type="button" class="nav-arrow" id="btn-prev-slot" title="Vorheriges Gerät: ${prevDevice.location || prevDevice.room}" aria-label="Vorheriges Gerät: ${prevDevice.location || prevDevice.room}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3.5 5 8l4.5 4.5" /></svg><span>${prevDevice.location || prevDevice.room}</span></button>
        <button type="button" class="nav-arrow" id="btn-next-slot" title="Nächstes Gerät: ${nextDevice.location || nextDevice.room}" aria-label="Nächstes Gerät: ${nextDevice.location || nextDevice.room}"><span>${nextDevice.location || nextDevice.room}</span><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 11 8l-4.5 4.5" /></svg></button>
      </div>
    </div>

    <header class="insp-head">
      <div class="insp-title-row">
        ${slotBadgeHtml(device)}
        <div>
          <h2>${device.room}</h2>
          <p class="insp-sub">${isSensor ? "Klima-Sensor" : "Radiator-Thermostat"}${device.location ? ` · ${device.location}` : ""}</p>
        </div>
        <span class="state ${mInfo.cls}">${mInfo.short}</span>
      </div>
    </header>

    <div class="duo">
      <div class="duo__col">
        <span class="duo__k">Ist-Temperatur</span>
        <span class="duo__v">${fmt(device.temperature)}<span class="unit">°C</span><span class="delta ${deltaClass}">${deltaText}</span></span>
        <span class="duo__note">Spanne ${fmt(minHist)}–${fmt(maxHist)} °C</span>
      </div>
      ${secondary}
    </div>

    <figure class="insp-chart chart-block">
      <figcaption>Temperaturverlauf (${device.history.length} Werte) <span>Min ${fmt(minHist)}° · Max ${fmt(maxHist)}°</span></figcaption>
      ${sparkline(
        device.history,
        "temperature",
        device.kind === "thermostat" ? "target_temperature" : null,
        device.activeStepIndex
      )}
    </figure>

    ${
      device.humidity != null
        ? `
          <figure class="insp-chart chart-block">
            <figcaption>Luftfeuchteverlauf (%) <span>Aktuell ${fmt(device.humidity, 0)} % rF</span></figcaption>
            ${sparkline(device.history, "humidity", null, device.activeStepIndex)}
          </figure>
        `
        : ""
    }

    <dl class="facts">
      ${metrics
        .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
        .join("")}
    </dl>

    ${
      siblings.length
        ? `
          <div class="siblings">
            <span class="siblings__label">Im selben Raum (${device.room})</span>
            <div class="siblings__list">
              ${siblings
                .map(
                  (s) =>
                    `<button type="button" class="sibling" data-sibling-slot="${s.slot}" title="${s.location || s.room}">${slotBadgeHtml(s, true)}<span>${s.location || s.room} · ${fmt(s.temperature)}°</span></button>`
                )
                .join("")}
            </div>
          </div>
        `
        : ""
    }
  `;

  document.getElementById("btn-back-overview")?.addEventListener("click", () => {
    selectSlot(null);
  });
  document.getElementById("btn-prev-slot")?.addEventListener("click", () => {
    selectSlot(prevSlot);
  });
  document.getElementById("btn-next-slot")?.addEventListener("click", () => {
    selectSlot(nextSlot);
  });
  panel.querySelectorAll("[data-sibling-slot]").forEach((btn) => {
    btn.addEventListener("click", () => selectSlot(btn.dataset.siblingSlot));
  });

  attachSparklineInteractions(panel);
}
