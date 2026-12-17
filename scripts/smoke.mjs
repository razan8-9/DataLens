/**
 * Headless end-to-end simulation: sample CSV -> parse -> stats ->
 * anomalies -> forecast, with assertions on sane known values.
 * Run: node scripts/smoke.mjs   (also covered by `npm test`)
 */
import assert from 'node:assert/strict';
import { parseDataset } from '../src/parser.js';
import { summarizeDataset, aggregateBy } from '../src/stats.js';
import { detectDatasetAnomalies } from '../src/anomaly.js';
import { forecastNext } from '../src/forecast.js';
import { cleanedCSV, buildInsightsReport } from '../src/exporter.js';
import { SAMPLE_CSV } from '../src/sampleData.js';

const ds = parseDataset(SAMPLE_CSV);
assert.equal(ds.rows.length, 216);
assert.equal(ds.columns.length, 7);
console.log(`parsed: ${ds.rows.length} rows x ${ds.columns.length} columns`);
console.log(`types:  ${ds.columns.map((c) => `${c.name}:${c.type}`).join(', ')}`);

const summaries = summarizeDataset(ds);
const revenue = summaries[4];
assert.ok(revenue.mean > 0 && revenue.median > 0 && revenue.std > 0);
console.log(
  `revenue: mean=${revenue.mean.toFixed(1)} median=${revenue.median} ` +
    `std=${revenue.std.toFixed(1)} min=${revenue.min} max=${revenue.max} ` +
    `missing=${revenue.missing}`,
);
console.log(`discount_pct missing: ${summaries[5].missing}`);

const anomalies = detectDatasetAnomalies(ds, { method: 'iqr' });
assert.ok(anomalies.total >= 2, 'planted outliers should be found');
console.log(
  `anomalies (IQR): ${anomalies.total} outlier values in ${anomalies.rowIndices.size} rows`,
);
for (const { column, result } of anomalies.byColumn) {
  for (const o of result.outliers) {
    console.log(`  ${column.name} row ${o.index + 1}: ${o.value} — ${o.reason}`);
  }
}

const monthly = aggregateBy(ds, 0, 4, 100)
  .slice()
  .sort((a, b) => a.label.localeCompare(b.label));
assert.equal(monthly.length, 18);
const forecast = forecastNext(monthly.map((d) => d.value), 6);
assert.ok(forecast && forecast.points.length === 6);
console.log(`monthly revenue points: ${monthly.length}`);
console.log(`forecast: ${forecast.explanation}`);
console.log(
  `next 6 monthly totals: ${forecast.points.map((p) => Math.round(p.value)).join(', ')}`,
);

const csv = cleanedCSV(ds, { dropRowIndices: anomalies.rowIndices });
assert.ok(csv.split('\n').length < ds.rows.length + 1);
const report = buildInsightsReport(ds, summaries, anomalies, {
  columnName: 'revenue (monthly total)',
  result: forecast,
});
assert.match(report, /DataLens insights report/);
console.log(
  `export: cleaned CSV ${csv.split('\n').length - 1} data rows (outliers dropped), ` +
    `report ${report.length} chars`,
);
console.log('SMOKE OK');
