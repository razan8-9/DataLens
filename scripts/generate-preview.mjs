/**
 * Generate preview/app-preview.svg (+ preview/preview-data.json) from the
 * app's own modules and built-in sample dataset. Nothing here is mocked:
 * every number is computed by src/parser.js, src/stats.js,
 * src/anomaly.js and src/forecast.js.
 *
 * Run: node scripts/generate-preview.mjs
 * Then optionally: python3 scripts/render-preview-raster.py  (PNG + GIF)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDataset } from '../src/parser.js';
import { summarizeDataset, aggregateBy } from '../src/stats.js';
import { detectDatasetAnomalies } from '../src/anomaly.js';
import { forecastNext } from '../src/forecast.js';
import { SAMPLE_CSV } from '../src/sampleData.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ds = parseDataset(SAMPLE_CSV);
const summaries = summarizeDataset(ds);
const anomalies = detectDatasetAnomalies(ds, { method: 'iqr' });
const monthly = aggregateBy(ds, 0, 4, 100)
  .slice()
  .sort((a, b) => a.label.localeCompare(b.label));
const byRegion = aggregateBy(ds, 1, 4);
const forecast = forecastNext(monthly.map((d) => d.value), 6);
const revenue = summaries[4];
const totalRevenue = monthly.reduce((s, d) => s + d.value, 0);

const data = {
  rows: ds.rows.length,
  columns: ds.columns.map((c) => `${c.name}:${c.type}`),
  totalRevenue,
  monthly: monthly.map((d) => ({ label: d.label.slice(0, 7), value: d.value })),
  byRegion,
  forecast: forecast.points.map((p) => Math.round(p.value)),
  forecastR2: Number(forecast.model.r2.toFixed(3)),
  anomalyCount: anomalies.total,
  anomalyRows: anomalies.rowIndices.size,
  revenueStats: {
    mean: Math.round(revenue.mean),
    median: revenue.median,
    std: Math.round(revenue.std),
    min: revenue.min,
    max: revenue.max,
  },
  discountMissing: summaries[5].missing,
};

const W = 1200;
const H = 675;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const money = (n) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`;

// --- monthly line chart geometry ---
const chart = { x: 70, y: 250, w: 660, h: 250 };
const series = data.monthly.map((d) => d.value);
const allY = [...series, ...data.forecast];
const yMin = Math.min(...allY) * 0.92;
const yMax = Math.max(...allY) * 1.05;
const xAt = (i) => chart.x + (i / (series.length + data.forecast.length - 1)) * chart.w;
const yAt = (v) => chart.y + chart.h - ((v - yMin) / (yMax - yMin)) * chart.h;
const linePoints = series.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
const forecastPoints = [
  `${xAt(series.length - 1).toFixed(1)},${yAt(series[series.length - 1]).toFixed(1)}`,
  ...data.forecast.map(
    (v, i) => `${xAt(series.length + i).toFixed(1)},${yAt(v).toFixed(1)}`,
  ),
].join(' ');
const gridLines = [0, 0.25, 0.5, 0.75, 1]
  .map((t) => {
    const v = yMin + t * (yMax - yMin);
    const y = yAt(v);
    return (
      `<line x1="${chart.x}" y1="${y.toFixed(1)}" x2="${chart.x + chart.w}" y2="${y.toFixed(1)}" stroke="#e2e8f0"/>` +
      `<text x="${chart.x - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="tick">${money(v)}</text>`
    );
  })
  .join('\n');
const xLabels = [0, 5, 11, 17]
  .map(
    (i) =>
      `<text x="${xAt(i).toFixed(1)}" y="${chart.y + chart.h + 24}" text-anchor="middle" class="tick">${data.monthly[i].label}</text>`,
  )
  .join('\n');

// --- region bars ---
const barArea = { x: 830, y: 250, w: 300, h: 250 };
const maxRegion = Math.max(...byRegion.map((d) => d.value));
const bars = byRegion
  .map((d, i) => {
    const slot = barArea.h / byRegion.length;
    const bw = (d.value / maxRegion) * (barArea.w - 90);
    const y = barArea.y + slot * i + 8;
    return (
      `<text x="${barArea.x}" y="${y + 16}" class="label">${esc(d.label)}</text>` +
      `<rect x="${barArea.x + 86}" y="${y}" width="${bw.toFixed(1)}" height="26" rx="4" fill="#2563eb"/>` +
      `<text x="${barArea.x + 92 + bw}" y="${y + 18}" class="tick">${money(d.value)}</text>`
    );
  })
  .join('\n');

const kpis = [
  [`${data.rows} rows × ${ds.columns.length} cols`, 'sample dataset'],
  [money(totalRevenue), 'total revenue'],
  [`${data.anomalyCount} outliers`, `in ${data.anomalyRows} rows (IQR)`],
  [`R² = ${data.forecastR2}`, 'linear trend fit'],
];
const kpiCards = kpis
  .map(([big, small], i) => {
    const x = 70 + i * 272;
    return (
      `<rect x="${x}" y="128" width="252" height="74" rx="10" fill="#ffffff" stroke="#e2e8f0"/>` +
      `<text x="${x + 20}" y="162" class="kpi">${esc(big)}</text>` +
      `<text x="${x + 20}" y="186" class="muted">${esc(small)}</text>`
    );
  })
  .join('\n');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">
  <style>
    .title { font-size: 40px; font-weight: 700; fill: #ffffff; }
    .subtitle { font-size: 16px; fill: #dbeafe; }
    .kpi { font-size: 22px; font-weight: 700; fill: #0f172a; }
    .muted { font-size: 14px; fill: #64748b; }
    .label { font-size: 14px; fill: #334155; }
    .tick { font-size: 12px; fill: #64748b; }
    .h { font-size: 17px; font-weight: 700; fill: #0f172a; }
  </style>
  <rect width="${W}" height="${H}" fill="#f1f5f9"/>
  <rect width="${W}" height="104" fill="#1e40af"/>
  <text x="70" y="52" class="title">DataLens — CSV explorer &amp; insights</text>
  <text x="70" y="82" class="subtitle">App preview · rendered from the built-in sample dataset by the app's own parser / stats / anomaly / forecast modules</text>
  ${kpiCards}
  <text x="70" y="232" class="h">Monthly revenue + 6-step linear forecast (dashed)</text>
  ${gridLines}
  <polyline points="${linePoints}" fill="none" stroke="#2563eb" stroke-width="3" stroke-linejoin="round"/>
  <polyline points="${forecastPoints}" fill="none" stroke="#d97706" stroke-width="3" stroke-dasharray="7 5" stroke-linejoin="round"/>
  ${xLabels}
  <text x="830" y="232" class="h">Revenue by region</text>
  ${bars}
  <rect x="70" y="548" width="1060" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0"/>
  <text x="92" y="580" class="label">revenue per row — mean ${data.revenueStats.mean.toLocaleString('en-US')} · median ${data.revenueStats.median.toLocaleString('en-US')} · std ${data.revenueStats.std.toLocaleString('en-US')} · min ${data.revenueStats.min.toLocaleString('en-US')} · max ${data.revenueStats.max.toLocaleString('en-US')} (planted outlier)</text>
  <text x="92" y="608" class="muted">columns: ${esc(data.columns.join('  ·  '))} · missing discount_pct values: ${data.discountMissing}</text>
  <text x="70" y="664" class="tick">Synthetic sample data generated in code (src/sampleData.js). Forecast is a simple linear model — R² shown, seasonality not modeled.</text>
</svg>
`;

mkdirSync(join(root, 'preview'), { recursive: true });
writeFileSync(join(root, 'preview', 'app-preview.svg'), svg);
writeFileSync(join(root, 'preview', 'preview-data.json'), `${JSON.stringify(data, null, 2)}\n`);
console.log(
  `preview written: ${data.rows} rows, total revenue ${totalRevenue}, ` +
    `${data.anomalyCount} outliers, forecast R2=${data.forecastR2}`,
);
