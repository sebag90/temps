import { ROOMS, APARTMENT_OUTLINE, SLOT_POS, SLOTS, VIEW_W, VIEW_H } from "./constants.js";
import { px, py, el, fmt, tempColor, roomThermalFill, thermostatIsOff, slotSort } from "./helpers.js";
import { activeSlot, showHeatmap, showPlanDetails } from "./state.js";
import { selectSlot } from "./inspector.js";

function deviceIcon(isSensor, cx, cy) {
  const g = el("g", { class: "device-icon", transform: `translate(${cx},${cy})`, "aria-hidden": "true" });
  if (isSensor) {
    g.appendChild(el("path", { d: "M -1.5 -4.2 a 1.5 1.5 0 0 1 3 0 v 4.4 a 2.5 2.5 0 1 1 -3 0 Z" }));
    g.appendChild(el("path", { class: "device-icon__fine", d: "M 0 -2.4 v 4.4" }));
    g.appendChild(el("circle", { class: "device-icon__dot", cx: 0, cy: 2.2, r: 1.1 }));
  } else {
    g.appendChild(el("rect", { x: -5.2, y: -4.3, width: 10.4, height: 6.8, rx: 1.5 }));
    g.appendChild(el("path", { d: "M -1.75 -4.3 v 6.8 M 1.75 -4.3 v 6.8" }));
    g.appendChild(el("path", { d: "M -3.7 2.5 v 1.9 M 3.7 2.5 v 1.9" }));
  }
  return g;
}

function buildPlan(svg) {
  svg.setAttribute("viewBox", `0 0 ${VIEW_W} ${VIEW_H}`);
  svg.replaceChildren();

  const roomsLayer = el("g", { class: "plan-rooms" });
  for (const room of ROOMS) {
    const pts = room.points.map(([x, y]) => `${px(x)},${py(y)}`).join(" ");
    const group = el("g", {
      class: "room-group",
      "data-room": room.name,
      tabindex: "0",
      role: "button",
    });
    const poly = el("polygon", { points: pts, class: "room" });
    const label = el("text", { class: "room-label", x: px(room.label[0]), y: py(room.label[1]) });
    label.textContent = room.name;
    const sub = el("text", { class: "room-sub", x: px(room.label[0]), y: py(room.label[1]) + 19 });
    group.append(poly, label, sub);

    const activate = () => {
      if (group.dataset.slot) selectSlot(group.dataset.slot);
    };
    group.addEventListener("click", activate);
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });

    roomsLayer.appendChild(group);
  }
  svg.appendChild(roomsLayer);

  const outlinePts = APARTMENT_OUTLINE.map(([x, y]) => `${px(x)},${py(y)}`).join(" ");
  svg.appendChild(el("polygon", { points: outlinePts, class: "apartment-outline" }));

  const devicesLayer = el("g", { class: "plan-devices" });
  const slots = Object.keys(SLOTS).sort((a, b) => slotSort(a) - slotSort(b));
  for (const slot of slots) {
    const meta = SLOTS[slot];
    const isSensor = meta.kind === "sensor";
    const [gx, gy] = SLOT_POS[slot] || [26, 14];
    const cx = px(gx);
    const cy = py(gy);

    const group = el("g", {
      class: `device ${meta.kind}`,
      "data-slot": slot,
      "data-room": meta.room,
      tabindex: "0",
      role: "button",
    });

    group.appendChild(el("circle", { class: "heating-halo", cx, cy, r: isSensor ? 17.5 : 18 }));
    group.appendChild(el("circle", { class: "active-ring", cx, cy, r: 17 }));

    if (isSensor) {
      group.appendChild(el("rect", { class: "marker", x: cx - 9.5, y: cy - 9.5, width: 19, height: 19, rx: 3 }));
    } else {
      group.appendChild(el("circle", { class: "marker", cx, cy, r: 11 }));
    }

    group.appendChild(deviceIcon(isSensor, cx, cy));

    const title = el("title");
    group.appendChild(title);

    const activate = () => selectSlot(slot);
    group.addEventListener("click", activate);
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });

    devicesLayer.appendChild(group);
  }
  svg.appendChild(devicesLayer);

  const readout = el("g", { class: "plan-readout" });
  svg.appendChild(readout);

  svg.dataset.built = "1";
}

export function renderPlan(devices, roomStats) {
  const svg = document.getElementById("plan");
  if (!svg) return;
  if (svg.dataset.built !== "1") buildPlan(svg);

  const activeDevice = devices.find((d) => d.slot === activeSlot);
  const activeRoomName = activeDevice ? activeDevice.room : null;

  svg.querySelectorAll(".room-group").forEach((group) => {
    const roomName = group.dataset.room;
    const stat = roomStats.get(roomName);
    const avgTemp = stat ? stat.avgTemp : null;
    const poly = group.querySelector(".room");
    const sub = group.querySelector(".room-sub");

    poly.style.fill = roomThermalFill(avgTemp, showHeatmap);
    group.classList.toggle("selected", activeRoomName === roomName);

    const preferred = stat && stat.devices.length
      ? stat.devices.find((d) => d.kind === "sensor") || stat.devices[0]
      : null;
    if (preferred) group.dataset.slot = preferred.slot;
    else delete group.dataset.slot;

    let subText = "";
    if (showPlanDetails && avgTemp != null && roomName !== "Flur") {
      subText = `${fmt(avgTemp)}°`;
      if (stat && stat.humidity != null) subText += ` · ${fmt(stat.humidity, 0)}%`;
    }
    sub.textContent = subText;

    const label = `Raum ${roomName}${avgTemp != null ? `, ${fmt(avgTemp)} Grad` : ""}`;
    group.setAttribute("aria-label", label);
  });

  const readout = svg.querySelector(".plan-readout");
  readout.replaceChildren();

  svg.querySelectorAll(".device").forEach((group) => {
    const slot = group.dataset.slot;
    const device = devices.find((d) => d.slot === slot);
    if (!device) {
      group.style.display = "none";
      return;
    }
    group.style.display = "";
    const isSensor = device.kind === "sensor";
    const off = thermostatIsOff(device);
    const heating = Boolean(device.heating);
    const active = device.slot === activeSlot;

    group.setAttribute(
      "class",
      `device ${device.kind}${heating ? " heating" : ""}${off ? " off" : ""}${active ? " active" : ""}`
    );

    const marker = group.querySelector(".marker");
    marker.style.fill = tempColor(device.temperature);

    let label = `${fmt(device.temperature)}°`;
    if (isSensor && device.humidity != null) label += ` · ${fmt(device.humidity, 0)}%`;
    else if (!isSensor && off) label += " · Aus";
    else if (!isSensor && device.target_temperature != null && device.target_temperature > 5.5) {
      label += ` → ${fmt(device.target_temperature, 0)}°`;
    }

    group.setAttribute(
      "aria-label",
      `${device.room}${device.location && device.location !== device.room ? `, ${device.location}` : ""}, ${fmt(device.temperature)} Grad${isSensor ? "" : off ? ", ausgeschaltet" : device.target_temperature != null ? `, Ziel ${fmt(device.target_temperature)} Grad` : ""}`
    );
    group.querySelector("title").textContent = `${slot} · ${device.room}${device.location && device.location !== device.room ? ` · ${device.location}` : ""} · ${label}`;

    // ponytail: static gy>=25 placement works for all 13 fixed slots; add collision layout only if dynamic devices arrive
    const [gx, gy] = SLOT_POS[slot] || [26, 14];
    const cx = px(gx);
    const cy = py(gy);
    const width = Math.max(48, label.length * 7.1 + 14);
    const height = 21;
    const above = gy >= 25;
    const ry = above ? cy - 27 : cy + 27;

    const tag = el("g", {
      class: `readout-tag${active ? " active" : ""}`,
      "data-slot": slot,
    });
    const rect = el("rect", {
      x: cx - width / 2,
      y: ry - height / 2,
      width,
      height,
      rx: 3,
    });
    const text = el("text", { x: cx, y: ry + 0.5 });
    text.textContent = label;
    tag.append(rect, text);
    tag.addEventListener("click", () => selectSlot(slot));
    readout.appendChild(tag);
  });
}

export function updateActiveHighlight() {
  const nextNode = activeSlot ? document.querySelector(`.device[data-slot="${activeSlot}"]`) : null;
  const activeRoom = nextNode ? nextNode.dataset.room : null;
  document.querySelectorAll(".device").forEach((node) => {
    node.classList.toggle("active", node.dataset.slot === activeSlot);
  });
  document.querySelectorAll(".readout-tag").forEach((node) => {
    node.classList.toggle("active", node.dataset.slot === activeSlot);
  });
  document.querySelectorAll(".room-group").forEach((group) => {
    group.classList.toggle("selected", group.dataset.room === activeRoom);
  });
}

export function slotBadgeHtml(device, small = false) {
  const off = thermostatIsOff(device);
  const classes = [
    "slot-badge",
    device.kind === "sensor" ? "slot-badge--sensor" : "",
    small ? "slot-badge--sm" : "",
    off ? "slot-badge--off" : "",
  ].filter(Boolean).join(" ");
  const style = off ? "" : ` style="background:${tempColor(device.temperature)}"`;
  return `<span class="${classes}"${style} aria-hidden="true">${device.slot}</span>`;
}
