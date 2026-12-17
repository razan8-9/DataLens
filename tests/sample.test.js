import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDataset } from '../src/parser.js';
import { summarizeDataset, aggregateBy } from '../src/stats.js';
import { detectDatasetAnomalies } from '../src/anomaly.js';
import { forecastNext } from '../src/forecast.js';
import { SAMPLE_CSV, sampleRows } from '../src/sampleData.js';

test('sample dataset parses with expected shape and types', () => {
  const ds = parseDataset(SAMPLE_CSV);
  assert.equal(ds.rows.length, 216); // 18 months × 4 regions × 3 products
  assert.deepEqual(
    ds.columns.map((c) => `${c.name}:${c.type}`),
    [
      'month:date',
      'region:string',
      'product:string',
      'units:number',
      'revenue:number',
      'discount_pct:number',
      'on_promotion:boolean',
    ],
  );
  assert.equal(sampleRows().length, 216);
});

test('sample summaries are sane and missing discounts are counted', () => {
  const ds = parseDataset(SAMPLE_CSV);
  const summaries = summarizeDataset(ds);
  const byName = Object.fromEntries(ds.columns.map((c, i) => [c.name, summaries[i]]));
  assert.equal(byName.region.unique, 4);
  assert.equal(byName.product.unique, 3);
  assert.ok(byName.discount_pct.missing > 0, 'planted missing values exist');
  assert.ok(byName.revenue.mean > 0 && byName.revenue.max > byName.revenue.median * 3);
});

test('planted revenue outliers are detected by IQR', () => {
  const ds = parseDataset(SAMPLE_CSV);
  const anomalies = detectDatasetAnomalies(ds, { method: 'iqr' });
  const revenue = anomalies.byColumn.find((e) => e.column.name === 'revenue');
  assert.ok(revenue.result.outliers.length >= 2);
  const maxOutlier = Math.max(...revenue.result.outliers.map((o) => o.value));
  assert.equal(maxOutlier, Math.max(...ds.rows.map((r) => r[4])));
});

test('monthly revenue aggregates to 18 points and forecasts forward', () => {
  const ds = parseDataset(SAMPLE_CSV);
  const monthly = aggregateBy(ds, 0, 4, 100)
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label));
  assert.equal(monthly.length, 18);
  assert.equal(monthly[0].label, '2024-01-01');
  const result = forecastNext(monthly.map((d) => d.value), 6);
  assert.ok(result);
  assert.equal(result.points.length, 6);
  assert.ok(result.points.every((p) => Number.isFinite(p.value)));
  assert.ok(result.model.r2 >= 0 && result.model.r2 <= 1);
});
