import { state, selectedStep, setSelectedStep, getEffectiveStep, isLiveView, playTimer, setPlayTimer, customRange, setCustomRange, getProjectedDevices, computeRoomStats } from "./state.js";
import { load, formatLastMeasurement } from "./api.js";
import { renderPlan, slotBadgeHtml } from "./plan.js";
import { renderInspector } from "./inspector.js";
import { largeSparkline, riverTimeline, attachSparklineInteractions } from "./charts.js";
import { fmt, thermostatIsOff, modeInfo, isoToDatetimeLocal, datetimeLocalToIso } from "./helpers.js";

const PLAY_ICON = `<path d="M4.5 3.2a.7.7 0 0 1 1.06-.6l7.2 4.8a.7.7 0 0 1 0 1.2l-7.2 4.8a.7.7 0 0 1-1.06-.6V3.2Z" />`;
const PAUSE_ICON = `<path d="M5 3h2v10H5V3Zm6 0h2v10h-2V3Z" />`;

export function setStatus(cls, msg) {
  const badge = document.getElementById("status-dot");
  const text = document.getElementById("meta-text");
  if (!badge || !text) return;
  badge.className = `status-dot ${cls}`;
  text.textContent = msg;
}

export function updateStatusHeader() {
  const lastStr = formatLastMeasurement();
  if (lastStr) {
    setStatus("good", `Verbunden · Letzte Messung ${lastStr}`);
  } else if (state && state.status === "error") {
    setStatus("error", `Fehler: ${state.error || "Unbekannt"}`);
  } else {
    setStatus("good", "Verbunden · System aktiv");
  }
}

function sourceLabel() {
  const src = state && state.source ? String(state.source) : "";
  if (src.startsWith("postgres")) return "PostgreSQL";
  if (/\.(db|sqlite3?)$/i.test(src) || src.startsWith("sqlite")) return "SQLite";
  if (src.endsWith(".json")) return "db.json";
  return src || "–";
}

export function updateFooter() {
  const footer = document.getElementById("snapshot-info");
  const sourceCode = document.getElementById("source");
  if (!state) return;
  const count = state.snapshots || 0;
  if (footer) footer.textContent = `${count} Messpunkte`;
  if (sourceCode) sourceCode.textContent = sourceLabel();
}

export function updateKPIs(devices) {
  const heatCount = devices.filter((d) => d.heating).length;
  const roomTemps = devices.map((d) => d.temperature).filter((v) => v != null);
  const avgTemp = roomTemps.length ? roomTemps.reduce((a, b) => a + b, 0) / roomTemps.length : null;

  const hums = devices.map((d) => d.humidity).filter((v) => v != null);
  const avgHum = hums.length ? hums.reduce((a, b) => a + b, 0) / hums.length : null;

  const kpiTemp = document.getElementById("kpi-avg-temp");
  const kpiHum = document.getElementById("kpi-avg-hum");
  const kpiHeat = document.getElementById("kpi-heating-status");
  const kpiTempSpread = document.getElementById("kpi-temp-spread");
  const kpiHealth = document.getElementById("kpi-health");
  const kpiHealthSub = document.getElementById("kpi-health-sub");

  if (kpiTemp) kpiTemp.textContent = avgTemp != null ? `${fmt(avgTemp)} °C` : "–";
  if (kpiHum) kpiHum.textContent = avgHum != null ? `${fmt(avgHum, 0)} %` : "–";
  if (kpiHeat) kpiHeat.textContent = heatCount > 0 ? `${heatCount} aktiv` : "Standby";
  if (kpiTempSpread && roomTemps.length) {
    const minT = Math.min(...roomTemps);
    const maxT = Math.max(...roomTemps);
    kpiTempSpread.textContent = `Min ${fmt(minT)}° · Max ${fmt(maxT)}°`;
  }
  const bats = devices.map((d) => d.battery).filter((v) => v != null);
  const minBat = bats.length ? Math.min(...bats) : null;
  if (kpiHealth) kpiHealth.textContent = minBat != null ? `Min ${minBat} %` : "100 %";
  if (kpiHealthSub) kpiHealthSub.textContent = `${devices.length} Geräte aktiv`;
}

export function updateScrubberUI() {
  const scrubber = document.getElementById("scrub-range");
  const badge = document.getElementById("scrub-badge");
  const label = document.getElementById("scrub-label");
  const marker = document.getElementById("river-marker");
  const liveBtn = document.getElementById("scrub-live");

  if (!state || !state.snapshots || state.snapshots <= 1) {
    if (scrubber) {
      scrubber.disabled = true;
      scrubber.max = 0;
      scrubber.value = 0;
    }
    if (badge) {
      badge.textContent = "Live";
      badge.className = "scrub-badge live";
    }
    if (label) label.textContent = "Messung 1 / 1";
    if (marker) marker.style.display = "none";
    if (liveBtn) liveBtn.classList.add("is-live");
    return;
  }

  const max = state.snapshots - 1;
  const step = getEffectiveStep();
  if (scrubber) {
    scrubber.disabled = false;
    scrubber.max = max;
    scrubber.value = step;
  }
  if (marker) {
    marker.style.display = "";
    marker.style.setProperty("--p", max > 0 ? (step / max).toFixed(4) : 0);
  }
  if (liveBtn) liveBtn.classList.toggle("is-live", isLiveView());

  if (badge && label) {
    const timestamps = state.timestamps || [];
    const ts = timestamps[step];
    const timeStr = ts
      ? new Date(ts).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      : `#${step + 1}`;

    if (isLiveView()) {
      badge.textContent = "Live";
      badge.className = "scrub-badge live";
      label.textContent = timeStr;
    } else {
      badge.textContent = "Verlauf";
      badge.className = "scrub-badge history";
      label.textContent = timeStr;
    }
  }
}

export function renderRiver(devices) {
  const svg = document.getElementById("river-svg");
  if (!svg) return;
  const stepsCount = state && state.snapshots ? state.snapshots : 0;
  const values = [];
  for (let s = 0; s < stepsCount; s++) {
    const temps = devices
      .map((d) => (d.history && d.history[s] ? d.history[s].temperature : null))
      .filter((v) => v != null);
    values.push(temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null);
  }
  svg.innerHTML = riverTimeline(values);
}

export function setStep(newStep) {
  if (!state || !state.snapshots) return;
  const max = state.snapshots - 1;
  setSelectedStep(Math.max(0, Math.min(max, newStep)));
  renderAll();
}

function stopPlayback() {
  if (!playTimer) return;
  clearInterval(playTimer);
  setPlayTimer(null);
  const playIcon = document.getElementById("scrub-play-icon");
  if (playIcon) playIcon.innerHTML = PLAY_ICON;
}

export function togglePlayback() {
  if (playTimer) {
    stopPlayback();
    return;
  }

  if (!state || !state.snapshots || state.snapshots <= 1) return;
  if (isLiveView()) {
    setSelectedStep(0);
  }

  const playIcon = document.getElementById("scrub-play-icon");
  if (playIcon) playIcon.innerHTML = PAUSE_ICON;

  const timer = setInterval(() => {
    if (!state || !state.snapshots) {
      stopPlayback();
      return;
    }
    const current = getEffectiveStep();
    if (current >= state.snapshots - 1) {
      stopPlayback();
    } else {
      setStep(current + 1);
    }
  }, 900);
  setPlayTimer(timer);
}

export function renderAll() {
  const devices = getProjectedDevices();
  const roomStats = computeRoomStats(devices);
  renderPlan(devices, roomStats);
  renderInspector(devices, roomStats);
  updateStatusHeader();
  updateFooter();
  updateKPIs(devices);
  updateScrubberUI();
  renderRiver(devices);
}

export function initControls() {
  document.getElementById("btn-refresh")?.addEventListener("click", () => load(true));

  const scrubber = document.getElementById("scrub-range");
  scrubber?.addEventListener("input", (e) => {
    stopPlayback();
    setStep(Number(e.target.value));
  });

  document.getElementById("scrub-play")?.addEventListener("click", togglePlayback);
  document.getElementById("scrub-prev")?.addEventListener("click", () => setStep(getEffectiveStep() - 1));
  document.getElementById("scrub-next")?.addEventListener("click", () => setStep(getEffectiveStep() + 1));
  document.getElementById("scrub-live")?.addEventListener("click", () => {
    if (state && state.snapshots) setStep(state.snapshots - 1);
  });

  document.querySelectorAll(".theme-btn, .theme-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("theme", next);
      renderAll();
    });
  });

  const savedTheme = localStorage.getItem("theme");
  if (savedTheme) {
    document.documentElement.setAttribute("data-theme", savedTheme);
  } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
    document.documentElement.setAttribute("data-theme", "dark");
  }

  initChronology();
}

export function initChronology() {
  const section = document.getElementById("timerange-modal");
  const openers = document.querySelectorAll("#btn-timerange, #btn-timerange-plan");
  const btnClose = document.getElementById("modal-close-btn");
  const applyBtn = document.getElementById("modal-apply-btn");
  const backBtn = document.getElementById("modal-back-btn");
  const startInput = document.getElementById("modal-start");
  const endInput = document.getElementById("modal-end");
  const checkboxesContainer = document.getElementById("modal-device-checkboxes");
  const selectAllBtn = document.getElementById("select-all-devices");
  const selectThermostatsBtn = document.getElementById("select-thermostats-devices");
  const selectSensorsBtn = document.getElementById("select-sensors-devices");
  const selectNoneBtn = document.getElementById("deselect-all-devices");
  const stepForm = document.getElementById("modal-step-form");
  const stepGraph = document.getElementById("modal-step-graph");
  const graphsContainer = document.getElementById("modal-graphs-container");
  const boundsInfo = document.getElementById("modal-bounds-info");
  const rangeBadge = document.getElementById("modal-range-badge");
  const countBadge = document.getElementById("modal-devices-count-badge");
  const filterPills = document.getElementById("modal-filter-pills");

  if (!section) return;
  let openedBy = null;

  const populateCheckboxes = () => {
    if (!checkboxesContainer) return;
    const devices = state && state.devices ? state.devices : [];
    checkboxesContainer.innerHTML = devices
      .map((d) => {
        const loc = d.location && d.location !== d.room
          ? (d.location.startsWith(d.room) ? d.location.slice(d.room.length).trim() : d.location)
          : "";
        const sub = loc || (d.kind === "sensor" ? "Klima-Sensor" : "Thermostat");
        return `
          <label class="check">
            <input type="checkbox" name="device-select" value="${d.slot}" data-kind="${d.kind}" checked />
            ${slotBadgeHtml(d, true)}
            <span><strong>${d.room}</strong> <span class="dim">· ${sub}</span></span>
          </label>
        `;
      })
      .join("");
  };

  const showForm = () => {
    if (stepForm) stepForm.hidden = false;
    if (stepGraph) stepGraph.hidden = true;
  };

  const openPanel = async () => {
    if (!state) {
      await load(false);
    }
    if (state) {
      if (startInput) startInput.value = isoToDatetimeLocal(state.start_timestamp);
      if (endInput) endInput.value = isoToDatetimeLocal(state.end_timestamp);
      if (boundsInfo) {
        const earliest = state.earliest_timestamp
          ? new Date(state.earliest_timestamp).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })
          : "–";
        boundsInfo.textContent = `Frühester Eintrag in der Datenbank: ${earliest}`;
      }
    }
    populateCheckboxes();
    showForm();
    if (graphsContainer) graphsContainer.innerHTML = "";
    section.hidden = false;
    section.classList.add("is-open");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    btnClose?.focus({ preventScroll: true });
  };

  const closePanel = () => {
    section.hidden = true;
    section.classList.remove("is-open");
    showForm();
    if (graphsContainer) graphsContainer.innerHTML = "";
    if (openedBy && typeof openedBy.focus === "function") {
      openedBy.focus({ preventScroll: true });
    }
  };

  openers.forEach((b) =>
    b.addEventListener("click", () => {
      openedBy = b;
      openPanel();
    })
  );
  btnClose?.addEventListener("click", closePanel);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !section.hidden) closePanel();
  });

  selectAllBtn?.addEventListener("click", () => {
    checkboxesContainer?.querySelectorAll("input[type=checkbox]").forEach((cb) => (cb.checked = true));
  });

  selectThermostatsBtn?.addEventListener("click", () => {
    checkboxesContainer?.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.checked = cb.dataset.kind === "thermostat";
    });
  });

  selectSensorsBtn?.addEventListener("click", () => {
    checkboxesContainer?.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.checked = cb.dataset.kind === "sensor";
    });
  });

  selectNoneBtn?.addEventListener("click", () => {
    checkboxesContainer?.querySelectorAll("input[type=checkbox]").forEach((cb) => (cb.checked = false));
  });

  document.querySelectorAll(".preset-btn, .chip[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const now = new Date();
      let start = new Date(now);
      if (preset === "24h") start.setHours(start.getHours() - 24);
      else if (preset === "48h") start.setHours(start.getHours() - 48);
      else if (preset === "7d") start.setDate(start.getDate() - 7);
      else if (preset === "all" && state && state.earliest_timestamp) {
        start = new Date(state.earliest_timestamp);
      } else {
        start.setHours(start.getHours() - 24);
      }
      if (startInput) startInput.value = isoToDatetimeLocal(start.toISOString());
      if (endInput) endInput.value = isoToDatetimeLocal(now.toISOString());
    });
  });

  backBtn?.addEventListener("click", () => {
    showForm();
  });

  filterPills?.querySelectorAll(".filter-pill, .chip[data-filter]").forEach((pill) => {
    pill.addEventListener("click", () => {
      filterPills.querySelectorAll(".filter-pill, .chip[data-filter]").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      const filter = pill.dataset.filter;
      let visibleCount = 0;
      graphsContainer?.querySelectorAll(".graph-block").forEach((box) => {
        const match = filter === "all" || box.dataset.kind === filter;
        box.style.display = match ? "" : "none";
        if (match) visibleCount++;
      });
      if (countBadge) {
        countBadge.textContent = `${visibleCount} Geräte`;
      }
    });
  });

  applyBtn?.addEventListener("click", async () => {
    const startVal = startInput ? datetimeLocalToIso(startInput.value) : null;
    const endVal = endInput ? datetimeLocalToIso(endInput.value) : null;

    setCustomRange({ start: startVal, end: endVal });
    await load(false);

    if (stepForm) stepForm.hidden = true;
    if (stepGraph) stepGraph.hidden = false;

    const selectedSlots = Array.from(
      checkboxesContainer?.querySelectorAll("input[type=checkbox]:checked") || []
    ).map((cb) => cb.value);

    const allDevs = state && state.devices ? state.devices : [];
    const activeDevices = allDevs.filter((d) => selectedSlots.includes(String(d.slot)));

    if (rangeBadge) {
      const sStr = state.start_timestamp ? new Date(state.start_timestamp).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "";
      const eStr = state.end_timestamp ? new Date(state.end_timestamp).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "";
      rangeBadge.textContent = sStr && eStr ? `${sStr} – ${eStr}` : "Benutzerdefinierter Zeitraum";
    }

    if (countBadge) {
      countBadge.textContent = `${activeDevices.length} von ${allDevs.length} Geräten`;
    }

    filterPills?.querySelectorAll(".filter-pill, .chip[data-filter]").forEach((p) => {
      p.classList.toggle("active", p.dataset.filter === "all");
    });

    if (graphsContainer) {
      graphsContainer.innerHTML = activeDevices
        .map((d) => {
          const isSensor = d.kind === "sensor";
          const off = thermostatIsOff(d);
          const mInfo = modeInfo(d);

          const temps = (d.history || []).map((h) => h.temperature).filter((t) => t != null);
          const minT = temps.length ? Math.min(...temps) : null;
          const maxT = temps.length ? Math.max(...temps) : null;
          const avgT = temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null;
          const curT = temps.length ? temps[temps.length - 1] : null;

          const hums = isSensor ? (d.history || []).map((h) => h.humidity).filter((h) => h != null) : [];
          const minH = hums.length ? Math.min(...hums) : null;
          const maxH = hums.length ? Math.max(...hums) : null;
          const curH = hums.length ? hums[hums.length - 1] : null;

          const batStr = d.battery != null ? `${fmt(d.battery, 0)} %` : "–";
          const rssiStr = d.rssi != null ? `${d.rssi} dBm` : "–";

          const metricItems = [
            `
              <div class="graph-metric">
                <span class="k">Ist-Temperatur</span>
                <span class="v">${fmt(curT)} °C</span>
                <span class="note">Min ${fmt(minT)}° · Max ${fmt(maxT)}° · Ø ${fmt(avgT)}°</span>
              </div>
            `,
            !isSensor
              ? `
                <div class="graph-metric">
                  <span class="k">Zieltemperatur</span>
                  <span class="v">${off ? "0 °C (Aus)" : `${fmt(d.target_temperature)} °C`}</span>
                  <span class="note">${mInfo.label}</span>
                </div>
              `
              : `
                <div class="graph-metric">
                  <span class="k">Luftfeuchtigkeit</span>
                  <span class="v">${fmt(curH, 0)} % rF</span>
                  <span class="note">Min ${fmt(minH, 0)} % · Max ${fmt(maxH, 0)} %</span>
                </div>
              `,
            `
              <div class="graph-metric">
                <span class="k">Batterie</span>
                <span class="v">${batStr}</span>
                <span class="note">${d.battery != null && d.battery < 40 ? "Niedrig" : "OK"}</span>
              </div>
            `,
            `
              <div class="graph-metric">
                <span class="k">Funk-Signal</span>
                <span class="v">${rssiStr}</span>
                <span class="note">Telemetrie</span>
              </div>
            `,
          ].join("");

          const hasHum = isSensor && hums.length > 0;
          const tempGraphHtml = `
            <div class="chart">
              <div class="chart__cap"><span>Temperaturverlauf (°C)</span><span>${fmt(curT)} °C</span></div>
              ${largeSparkline(d.history, "temperature", !isSensor ? "target_temperature" : null)}
            </div>
          `;

          const humGraphHtml = hasHum
            ? `
              <div class="chart">
                <div class="chart__cap"><span>Luftfeuchteverlauf (% rF)</span><span>Aktuell ${fmt(curH, 0)} %</span></div>
                ${largeSparkline(d.history, "humidity", null)}
              </div>
            `
            : "";

          const loc = d.location && d.location !== d.room
            ? (d.location.startsWith(d.room) ? d.location.slice(d.room.length).trim() : d.location)
            : "";
          const sub = loc ? `· ${loc}` : "";

          return `
            <article class="graph-block" data-kind="${d.kind}">
              <header class="graph-block__head">
                <h3 class="graph-block__title">
                  ${slotBadgeHtml(d, true)}
                  <span>${d.room} <span class="dim">${sub}</span></span>
                </h3>
                <span class="state ${mInfo.cls}">${mInfo.short}</span>
              </header>
              <div class="graph-metrics">
                ${metricItems}
              </div>
              <div class="graph-charts${hasHum ? " has-two" : ""}">
                ${tempGraphHtml}
                ${humGraphHtml}
              </div>
            </article>
          `;
        })
        .join("");

      attachSparklineInteractions(graphsContainer);
    }
  });
}
