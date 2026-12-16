import { fmt, escapeAttr, chartTimeLabel, el } from "./helpers.js";

let sparkSeq = 0;

export function getTargetAt(history, targetKey, idx) {
  if (!targetKey) return null;
  if (history[idx] && history[idx][targetKey] != null) {
    const p = history[idx];
    if (p.on === false || p.mode === "off") return 0;
    return history[idx][targetKey];
  }
  for (let j = idx; j >= 0; j--) {
    if (history[j] && history[j][targetKey] != null) {
      const p = history[j];
      if (p.on === false || p.mode === "off") return 0;
      return history[j][targetKey];
    }
  }
  for (let j = idx; j < history.length; j++) {
    if (history[j] && history[j][targetKey] != null) {
      const p = history[j];
      if (p.on === false || p.mode === "off") return 0;
      return history[j][targetKey];
    }
  }
  return null;
}

function smoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function buildSpark(history, key, targetKey, opts) {
  const { w, h, pad, strokeWidth, fontSize, activeStepIdx = null } = opts;
  const values = (history || []).map((point) => point[key]).filter((v) => v != null);
  if (!values.length) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;

  const targetPoints = targetKey
    ? (history || [])
        .map((p) => (p.on === false || p.mode === "off" ? 0 : p[targetKey]))
        .filter((v) => v != null)
    : [];
  const activeTargets = targetPoints.filter((t) => t > 0);

  let min = Math.min(...values, ...(activeTargets.length ? activeTargets : []));
  let max = Math.max(...values, ...(activeTargets.length ? activeTargets : []));
  if (key === "temperature") {
    min -= 2.5;
    max += 2.5;
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min || 1;
  const n = Math.max(history.length - 1, 1);
  const x = (i) => pad.left + (i / n) * (w - pad.left - pad.right);
  const y = (v) => {
    if (v <= 0) return h - pad.bottom;
    const clampedV = Math.max(min, Math.min(max, v));
    return pad.top + (1 - (clampedV - min) / span) * (h - pad.top - pad.bottom);
  };

  const ptsArray = history
    .map((point, i) => {
      if (!point || point[key] == null) return null;
      let targetVal = null;
      if (targetKey) {
        if (point.on === false || point.mode === "off") targetVal = 0;
        else if (point[targetKey] != null) targetVal = point[targetKey];
        else targetVal = getTargetAt(history, targetKey, i);
      }
      return {
        i,
        x: Number(x(i).toFixed(1)),
        y: Number(y(point[key]).toFixed(1)),
        val: point[key],
        target: targetVal,
        label: chartTimeLabel(point.collected_at) || `#${i + 1}`,
      };
    })
    .filter(Boolean);

  const pts = ptsArray.map((p) => `${p.x},${p.y}`).join(" ");
  const area = `${ptsArray[0].x},${h - pad.bottom} ${pts} ${ptsArray[ptsArray.length - 1].x},${h - pad.bottom}`;
  const unit = key === "humidity" ? "%" : "°";
  const midVal = (min + max) / 2;
  const seriesData = escapeAttr(JSON.stringify(ptsArray.map(({ x: pxv, y: pyv, val, target, label }) => ({ x: pxv, y: pyv, val, target, label }))));
  const gid = `sparkWash${++sparkSeq}`;

  const targetPtsArray = targetKey
    ? history
        .map((point, i) => {
          if (!point) return null;
          let val = null;
          if (point.on === false || point.mode === "off") val = 0;
          else if (point[targetKey] != null) val = point[targetKey];
          else val = getTargetAt(history, targetKey, i);
          if (val == null) return null;
          return { i, x: Number(x(i).toFixed(1)), y: Number(y(val).toFixed(1)), val };
        })
        .filter(Boolean)
    : [];

  const targetPts = targetPtsArray.map((p) => `${p.x},${p.y}`).join(" ");
  const targetPolyline = targetPtsArray.length
    ? `<polyline class="spark-target-line" points="${targetPts}" stroke-width="${strokeWidth * 0.7}" />`
    : "";

  const latestTarget = targetPtsArray.length ? targetPtsArray[targetPtsArray.length - 1].val : null;
  const lastTargetPt = targetPtsArray.length ? targetPtsArray[targetPtsArray.length - 1] : null;
  const targetLabelText = latestTarget != null ? (latestTarget <= 0 ? `Ziel 0${unit} (Aus)` : `Ziel ${fmt(latestTarget)}${unit}`) : "";
  const targetLabel = latestTarget != null && lastTargetPt
    ? `<text class="spark-target-label" x="${(w - pad.right).toFixed(1)}" y="${Math.max(pad.top + fontSize, Math.min(h - pad.bottom - 4, lastTargetPt.y - 5)).toFixed(1)}" text-anchor="end" font-size="${fontSize}">${targetLabelText}</text>`
    : "";

  let activeDot = "";
  if (activeStepIdx != null && activeStepIdx >= 0) {
    const idx = Math.min(activeStepIdx, history.length - 1);
    const point = history[idx];
    if (point && point[key] != null) {
      activeDot = `<circle class="spark-active" cx="${x(idx).toFixed(1)}" cy="${y(point[key]).toFixed(1)}" r="${strokeWidth + 1.4}" />`;
    }
  }

  const modClass = key === "humidity" ? " spark--humidity" : "";

  return `
    <svg class="spark${modClass}" viewBox="0 0 ${w} ${h}"
         data-unit="${unit}" data-top="${pad.top}" data-bottom="${h - pad.bottom}"
         data-right="${w - pad.right}" data-points="${seriesData}">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop class="spark-stop-a" offset="0" />
          <stop class="spark-stop-b" offset="1" />
        </linearGradient>
      </defs>
      <line class="spark-grid" x1="${pad.left}" y1="${y(midVal).toFixed(1)}" x2="${w - pad.right}" y2="${y(midVal).toFixed(1)}" />
      <line class="spark-base" x1="${pad.left}" y1="${h - pad.bottom}" x2="${w - pad.right}" y2="${h - pad.bottom}" />

      <polygon points="${area}" fill="url(#${gid})" />
      <polyline class="spark-line" points="${pts}" fill="none" stroke-width="${strokeWidth}" />
      ${targetPolyline}
      ${targetLabel}
      ${activeDot}

      <text class="spark-axis" x="${pad.left - 6}" y="${pad.top + fontSize * 0.3}" text-anchor="end" font-size="${fontSize}">${fmt(max, key === "humidity" ? 0 : 1)}${unit}</text>
      <text class="spark-axis" x="${pad.left - 6}" y="${(y(midVal) + fontSize * 0.3).toFixed(1)}" text-anchor="end" font-size="${fontSize}">${fmt(midVal, key === "humidity" ? 0 : 1)}${unit}</text>
      <text class="spark-axis" x="${pad.left - 6}" y="${h - pad.bottom + fontSize * 0.3}" text-anchor="end" font-size="${fontSize}">${fmt(min, key === "humidity" ? 0 : 1)}${unit}</text>

      <rect class="spark-hit" x="${pad.left}" y="${pad.top}"
            width="${w - pad.left - pad.right}" height="${h - pad.top - pad.bottom}" />
    </svg>
  `;
}

export function sparkline(history, key, targetKey, activeStepIdx = null) {
  return buildSpark(history, key, targetKey, {
    w: 360,
    h: 112,
    pad: { top: 14, right: 10, bottom: 16, left: 34 },
    strokeWidth: 1.9,
    fontSize: 9.5,
    activeStepIdx,
  });
}

export function largeSparkline(history, key, targetKey) {
  return buildSpark(history, key, targetKey, {
    w: 780,
    h: 160,
    pad: { top: 18, right: 16, bottom: 22, left: 42 },
    strokeWidth: 2.2,
    fontSize: 10,
  });
}

export function riverTimeline(values) {
  const clean = (values || []).map((v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v)));
  const indices = [];
  const nums = [];
  clean.forEach((v, i) => {
    if (v != null) {
      indices.push(i);
      nums.push(v);
    }
  });
  const defs = `<defs><linearGradient id="riverWash" x1="0" y1="0" x2="0" y2="1"><stop class="river__stop-a" offset="0" /><stop class="river__stop-b" offset="1" /></linearGradient></defs>`;
  if (nums.length < 2) {
    return `${defs}<line class="river__baseline" x1="0" y1="42" x2="800" y2="42" />`;
  }

  const n = clean.length - 1 || 1;
  const minV = Math.min(...nums);
  const maxV = Math.max(...nums);
  const span = Math.max(0.8, maxV - minV);
  const x = (i) => (i / n) * 800;
  const y = (v) => 10 + (1 - (v - minV) / span) * 26;

  const pts = indices.map((i) => [x(i), y(clean[i])]);
  const line = smoothPath(pts);
  const area = `${line} L ${pts[pts.length - 1][0].toFixed(1)} 58 L ${pts[0][0].toFixed(1)} 58 Z`;
  const current = smoothPath(pts.map(([pxv, pyv]) => [pxv, Math.min(55, pyv + 7)]));

  return `
    ${defs}
    <path class="river__area" d="${area}" />
    <path class="river__current" d="${current}" />
    <path class="river__line" d="${line}" />
  `;
}

export function attachSparklineInteractions(root = document) {
  root.querySelectorAll(".spark").forEach((svg) => {
    if (svg.dataset.sparkReady === "1") return;
    const hit = svg.querySelector(".spark-hit");
    if (!hit) return;

    let points = [];
    try {
      points = JSON.parse(svg.getAttribute("data-points") || "[]");
    } catch {
      return;
    }
    if (!points.length) return;
    svg.dataset.sparkReady = "1";

    const unit = svg.getAttribute("data-unit") || "";
    const top = Number(svg.getAttribute("data-top")) || 16;
    const bottom = Number(svg.getAttribute("data-bottom")) || 94;
    const right = Number(svg.getAttribute("data-right")) || 346;
    const viewBox = (svg.getAttribute("viewBox") || "0 0 360 112").split(/\s+/).map(Number);
    const width = viewBox[2] || 360;

    const hasTarget = points.some((p) => p.target != null);
    const tipH = hasTarget ? 42 : 28;

    const cursor = el("g", { class: "spark-cursor" });
    cursor.style.display = "none";
    const vline = el("line", { class: "spark-cursor-line", y1: top, y2: bottom });
    const dot = el("circle", { class: "spark-cursor-dot", r: 3.4 });
    const tipBg = el("rect", { class: "spark-cursor-bg", rx: 2, height: tipH });
    const tipValue = el("text", { class: "spark-cursor-value" });
    const tipTarget = hasTarget ? el("text", { class: "spark-cursor-target" }) : null;
    const tipTime = el("text", { class: "spark-cursor-time" });
    if (tipTarget) cursor.append(vline, dot, tipBg, tipValue, tipTarget, tipTime);
    else cursor.append(vline, dot, tipBg, tipValue, tipTime);
    svg.appendChild(cursor);

    const nearestPoint = (pointerX) => {
      let lo = 0;
      let hi = points.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].x < pointerX) lo = mid + 1;
        else hi = mid;
      }
      const after = points[lo];
      const before = points[Math.max(0, lo - 1)];
      return Math.abs(before.x - pointerX) <= Math.abs(after.x - pointerX) ? before : after;
    };

    const move = (event) => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const svgPoint = svg.createSVGPoint();
      svgPoint.x = event.clientX;
      svgPoint.y = event.clientY;
      const pointerX = svgPoint.matrixTransform(ctm.inverse()).x;

      if (pointerX < points[0].x - 8 || pointerX > points[points.length - 1].x + 8) {
        cursor.style.display = "none";
        return;
      }

      const p = nearestPoint(pointerX);
      const valueText = `${fmt(p.val)}${unit}`;
      tipValue.textContent = valueText;
      tipTime.textContent = p.label;
      const targetStr = tipTarget && p.target != null
        ? (p.target <= 0 ? `Ziel: 0${unit} (Aus)` : `Ziel: ${fmt(p.target)}${unit}`)
        : "";
      if (tipTarget) tipTarget.textContent = targetStr;
      const longestText = Math.max(valueText.length, p.label.length, targetStr.length);
      const tipW = Math.max(56, longestText * 5.8 + 12);
      let tipX = p.x + 8;
      if (tipX + tipW > right + 8) tipX = p.x - 8 - tipW;
      tipX = Math.max(2, Math.min(width - tipW - 2, tipX));
      const tipY = Math.max(top, Math.min(bottom - tipH, p.y - tipH / 2));

      vline.setAttribute("x1", p.x);
      vline.setAttribute("x2", p.x);
      dot.setAttribute("cx", p.x);
      dot.setAttribute("cy", p.y);
      tipBg.setAttribute("x", tipX.toFixed(1));
      tipBg.setAttribute("y", tipY.toFixed(1));
      tipBg.setAttribute("width", tipW.toFixed(1));
      tipValue.setAttribute("x", (tipX + 6).toFixed(1));
      tipValue.setAttribute("y", (tipY + 11).toFixed(1));
      if (tipTarget) {
        tipTarget.setAttribute("x", (tipX + 6).toFixed(1));
        tipTarget.setAttribute("y", (tipY + 25).toFixed(1));
        tipTime.setAttribute("x", (tipX + 6).toFixed(1));
        tipTime.setAttribute("y", (tipY + 37).toFixed(1));
      } else {
        tipTime.setAttribute("x", (tipX + 6).toFixed(1));
        tipTime.setAttribute("y", (tipY + 22).toFixed(1));
      }
      cursor.style.display = "";
    };

    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", () => {
      cursor.style.display = "none";
    });
  });
}
