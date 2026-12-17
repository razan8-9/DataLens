/**
 * Canvas charts with zero dependencies: bar, line, scatter, histogram,
 * and a line+forecast view. Each draw function takes a 2D context plus
 * plain data, so the UI owns sizing/DPR and this module owns geometry.
 *
 * The pure helpers (niceTicks, scaleLinear) are exported for unit tests.
 */

export const PALETTE = {
  accent: '#2563eb',
  accentSoft: 'rgba(37, 99, 235, 0.18)',
  forecast: '#d97706',
  outlier: '#dc2626',
  grid: 'rgba(100, 116, 139, 0.25)',
  axis: '#64748b',
  text: '#334155',
};

export function scaleLinear(domainMin, domainMax, rangeMin, rangeMax) {
  if (domainMax === domainMin) return () => (rangeMin + rangeMax) / 2;
  const ratio = (rangeMax - rangeMin) / (domainMax - domainMin);
  return (value) => rangeMin + (value - domainMin) * ratio;
}

/** "Nice" axis ticks (1/2/5 × 10^n steps) covering [min, max]. */
export function niceTicks(min, max, targetCount = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];
  const span = max - min;
  const rawStep = span / targetCount;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step =
    normalized >= 5 ? 5 * magnitude
    : normalized >= 2 ? 2 * magnitude
    : magnitude;
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-9; v += step) {
    ticks.push(Math.round(v / step) * step);
  }
  return ticks;
}

export function formatTick(value) {
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

const MARGIN = { top: 16, right: 16, bottom: 44, left: 64 };

function plotArea(width, height) {
  return {
    x: MARGIN.left,
    y: MARGIN.top,
    width: Math.max(10, width - MARGIN.left - MARGIN.right),
    height: Math.max(10, height - MARGIN.top - MARGIN.bottom),
  };
}

function drawAxes(ctx, area, yTicks, yScale, { xLabel = '', yLabel = '' } = {}) {
  ctx.save();
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.text;
  ctx.strokeStyle = PALETTE.grid;
  ctx.lineWidth = 1;
  for (const tick of yTicks) {
    const y = yScale(tick);
    ctx.beginPath();
    ctx.moveTo(area.x, y);
    ctx.lineTo(area.x + area.width, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatTick(tick), area.x - 8, y);
  }
  ctx.strokeStyle = PALETTE.axis;
  ctx.beginPath();
  ctx.moveTo(area.x, area.y);
  ctx.lineTo(area.x, area.y + area.height);
  ctx.lineTo(area.x + area.width, area.y + area.height);
  ctx.stroke();
  ctx.textAlign = 'center';
  if (xLabel) ctx.fillText(xLabel, area.x + area.width / 2, area.y + area.height + 32);
  if (yLabel) {
    ctx.save();
    ctx.translate(16, area.y + area.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function emptyMessage(ctx, width, height, message) {
  ctx.save();
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.axis;
  ctx.textAlign = 'center';
  ctx.fillText(message, width / 2, height / 2);
  ctx.restore();
}

function drawCategoryLabels(ctx, area, labels, centers) {
  ctx.save();
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.text;
  const rotate = labels.some((l) => String(l).length > 9) || labels.length > 8;
  labels.forEach((label, i) => {
    const text = String(label).length > 16 ? `${String(label).slice(0, 15)}…` : String(label);
    if (rotate) {
      ctx.save();
      ctx.translate(centers[i], area.y + area.height + 6);
      ctx.rotate(-Math.PI / 5);
      ctx.textAlign = 'right';
      ctx.fillText(text, 0, 0);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(text, centers[i], area.y + area.height + 16);
    }
  });
  ctx.restore();
}

/** items: [{label, value}] */
export function drawBarChart(ctx, width, height, items, options = {}) {
  ctx.clearRect(0, 0, width, height);
  if (!items.length) return emptyMessage(ctx, width, height, 'No data to chart.');
  const area = plotArea(width, height);
  const max = Math.max(...items.map((d) => d.value), 0);
  const min = Math.min(...items.map((d) => d.value), 0);
  const yScale = scaleLinear(min, max, area.y + area.height, area.y);
  drawAxes(ctx, area, niceTicks(min, max), yScale, options);
  const slot = area.width / items.length;
  const barWidth = Math.min(56, slot * 0.68);
  const zeroY = yScale(0);
  const centers = [];
  items.forEach((item, i) => {
    const cx = area.x + slot * i + slot / 2;
    centers.push(cx);
    const y = yScale(item.value);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(cx - barWidth / 2, Math.min(y, zeroY), barWidth, Math.abs(zeroY - y));
  });
  drawCategoryLabels(ctx, area, items.map((d) => d.label), centers);
}

/**
 * points: [{x:number, y:number, label?:string, outlier?:boolean}]
 * options.forecastPoints: [{x, y}] drawn dashed after the series.
 */
export function drawLineChart(ctx, width, height, points, options = {}) {
  ctx.clearRect(0, 0, width, height);
  const clean = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (clean.length < 2) return emptyMessage(ctx, width, height, 'Need at least two points.');
  const forecast = (options.forecastPoints ?? []).filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
  );
  const area = plotArea(width, height);
  const all = [...clean, ...forecast];
  const xMin = Math.min(...all.map((p) => p.x));
  const xMax = Math.max(...all.map((p) => p.x));
  const yMin = Math.min(...all.map((p) => p.y));
  const yMax = Math.max(...all.map((p) => p.y));
  const pad = (yMax - yMin) * 0.08 || 1;
  const xScale = scaleLinear(xMin, xMax, area.x, area.x + area.width);
  const yScale = scaleLinear(yMin - pad, yMax + pad, area.y + area.height, area.y);
  drawAxes(ctx, area, niceTicks(yMin - pad, yMax + pad), yScale, options);

  // Area fill + line
  ctx.beginPath();
  clean.forEach((p, i) => {
    const x = xScale(p.x);
    const y = yScale(p.y);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = PALETTE.accent;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineTo(xScale(clean[clean.length - 1].x), area.y + area.height);
  ctx.lineTo(xScale(clean[0].x), area.y + area.height);
  ctx.closePath();
  ctx.fillStyle = PALETTE.accentSoft;
  ctx.fill();

  if (forecast.length) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = PALETTE.forecast;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const last = clean[clean.length - 1];
    ctx.moveTo(xScale(last.x), yScale(last.y));
    for (const p of forecast) ctx.lineTo(xScale(p.x), yScale(p.y));
    ctx.stroke();
    ctx.restore();
  }

  for (const p of clean) {
    if (!p.outlier) continue;
    ctx.beginPath();
    ctx.arc(xScale(p.x), yScale(p.y), 5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.outlier;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  const labelIdx = [0, Math.floor((clean.length - 1) / 2), clean.length - 1];
  drawCategoryLabels(
    ctx,
    area,
    labelIdx.map((i) => clean[i].label ?? clean[i].x),
    labelIdx.map((i) => xScale(clean[i].x)),
  );
}

/** points: [{x, y, outlier?}] */
export function drawScatterChart(ctx, width, height, points, options = {}) {
  ctx.clearRect(0, 0, width, height);
  const clean = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!clean.length) return emptyMessage(ctx, width, height, 'No numeric pairs to chart.');
  const area = plotArea(width, height);
  const xMin = Math.min(...clean.map((p) => p.x));
  const xMax = Math.max(...clean.map((p) => p.x));
  const yMin = Math.min(...clean.map((p) => p.y));
  const yMax = Math.max(...clean.map((p) => p.y));
  const xPad = (xMax - xMin) * 0.06 || 1;
  const yPad = (yMax - yMin) * 0.06 || 1;
  const xScale = scaleLinear(xMin - xPad, xMax + xPad, area.x, area.x + area.width);
  const yScale = scaleLinear(yMin - yPad, yMax + yPad, area.y + area.height, area.y);
  drawAxes(ctx, area, niceTicks(yMin - yPad, yMax + yPad), yScale, options);
  ctx.save();
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.text;
  ctx.textAlign = 'center';
  for (const tick of niceTicks(xMin - xPad, xMax + xPad)) {
    ctx.fillText(formatTick(tick), xScale(tick), area.y + area.height + 16);
  }
  ctx.restore();
  for (const p of clean) {
    ctx.beginPath();
    ctx.arc(xScale(p.x), yScale(p.y), p.outlier ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = p.outlier ? PALETTE.outlier : 'rgba(37, 99, 235, 0.65)';
    ctx.fill();
    if (p.outlier) {
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
  }
}

/** bins: [{start, end, count}] from stats.histogramBins */
export function drawHistogram(ctx, width, height, bins, options = {}) {
  ctx.clearRect(0, 0, width, height);
  if (!bins.length) return emptyMessage(ctx, width, height, 'No numeric data to chart.');
  const area = plotArea(width, height);
  const max = Math.max(...bins.map((b) => b.count));
  const yScale = scaleLinear(0, max, area.y + area.height, area.y);
  drawAxes(ctx, area, niceTicks(0, max), yScale, { ...options, yLabel: options.yLabel ?? 'count' });
  const slot = area.width / bins.length;
  const centers = [];
  bins.forEach((bin, i) => {
    const x = area.x + slot * i;
    centers.push(x + slot / 2);
    const y = yScale(bin.count);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(x + 1, y, slot - 2, area.y + area.height - y);
  });
  const step = Math.ceil(bins.length / 6);
  const shown = bins.filter((_, i) => i % step === 0);
  drawCategoryLabels(
    ctx,
    area,
    shown.map((b) => formatTick(b.start)),
    shown.map((b) => centers[bins.indexOf(b)]),
  );
}
