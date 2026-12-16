import { SCALE, MARGIN } from "./constants.js";

export const SVG_NS = "http://www.w3.org/2000/svg";

export const px = (x) => MARGIN + x * SCALE.x;
export const py = (y) => MARGIN + y * SCALE.y;

export const el = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, v);
  }
  return node;
};

export const fmt = (v, digits = 1) =>
  v == null || Number.isNaN(Number(v)) ? "–" : Number(v).toFixed(digits).replace(".", ",");

const TEMP_STOPS_LIGHT = [
  [16, [47, 111, 168]],
  [20.5, [46, 118, 87]],
  [24.2, [168, 95, 24]],
  [27, [176, 60, 39]],
];

const TEMP_STOPS_DARK = [
  [16, [90, 159, 216]],
  [20.5, [92, 179, 143]],
  [24.2, [224, 162, 87]],
  [27, [234, 122, 92]],
];

export function tempRgb(t) {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  const stops = dark ? TEMP_STOPS_DARK : TEMP_STOPS_LIGHT;
  if (t == null || Number.isNaN(Number(t))) return dark ? [110, 127, 141] : [139, 152, 164];
  const v = Number(t);
  if (v <= stops[0][0]) return stops[0][1];
  if (v >= stops[stops.length - 1][0]) return stops[stops.length - 1][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (v >= t0 && v <= t1) {
      const k = (v - t0) / (t1 - t0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k));
    }
  }
  return stops[0][1];
}

export function tempColor(t) {
  const [r, g, b] = tempRgb(t);
  return `rgb(${r}, ${g}, ${b})`;
}

export function roomThermalFill(t, showHeatmap) {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  if (!showHeatmap || t == null) {
    return dark ? "rgba(108, 166, 221, 0.05)" : "rgba(31, 92, 146, 0.04)";
  }
  const [r, g, b] = tempRgb(t);
  const alpha = dark ? 0.2 : 0.14;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const slotSort = (slot) =>
  /^[0-9]+$/.test(slot) ? Number(slot) : 100 + slot.charCodeAt(0);

export function rssiQuality(rssi) {
  if (rssi == null) return { label: "–", pct: 0, color: "var(--muted)" };
  if (rssi >= -55) return { label: "Exzellent", pct: 100, color: "var(--positive)" };
  if (rssi >= -68) return { label: "Gut", pct: 75, color: "var(--positive)" };
  if (rssi >= -78) return { label: "Mittel", pct: 50, color: "var(--warm)" };
  return { label: "Schwach", pct: 25, color: "var(--heating)" };
}

export function thermostatIsOff(device) {
  return device.on === false || device.mode === "off";
}

export function isThermostatHeating(device) {
  if (device.kind !== "thermostat" || thermostatIsOff(device)) return false;
  const roomTemp = device.roomTemperature;
  const target = device.target_temperature;
  if (roomTemp == null || target == null) return device.mode === "heating";
  return roomTemp < target;
}

export function modeInfo(device) {
  if (device.kind === "sensor") {
    return { label: "Aktiv · Klima", cls: "ready", short: "Aktiv" };
  }
  if (thermostatIsOff(device)) {
    return { label: "Ausgeschaltet", cls: "off", short: "Aus" };
  }
  if (device.heating) {
    return { label: "Heizt aktiv", cls: "heating", short: "Heizt" };
  }
  if (device.target_temperature != null && device.target_temperature <= 6.0) {
    return { label: "Frostschutz (5°)", cls: "frost", short: "Frostschutz" };
  }
  return { label: "Bereit (Idle)", cls: "ready", short: "Bereit" };
}

export const escapeAttr = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export function chartTimeLabel(raw) {
  if (!raw) return "";
  const when = new Date(raw);
  if (Number.isNaN(when.getTime())) return "";
  const time = when.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const sameDay = when.toDateString() === new Date().toDateString();
  return sameDay
    ? time
    : `${when.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${time}`;
}

export function isoToDatetimeLocal(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function datetimeLocalToIso(localStr) {
  if (!localStr) return null;
  const d = new Date(localStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
