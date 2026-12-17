import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks, scaleLinear, formatTick } from '../src/charts.js';
import { toCSV, cleanedCSV, buildInsightsReport } from '../src/exporter.js';
import { parseDataset } from '../src/parser.js';
import { summarizeDataset } from '../src/stats.js';
import { detectDatasetAnomalies } from '../src/anomaly.js';
import { forecastNext } from '../src/forecast.js';

test('niceTicks produces round steps inside the range', () => {
  assert.deepEqual(niceTicks(0, 100), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(3, 3), [3]);
  const ticks = niceTicks(0.13, 0.87);
  assert.ok(ticks.every((t) => t >= 0.13 && t <= 0.87));
  assert.ok(ticks.length >= 3);
});

test('scaleLinear maps domain to range', () => {
  const s = scaleLinear(0, 10, 100, 200);
  assert.equal(s(0), 100);
  assert.equal(s(5), 150);
  assert.equal(s(10), 200);
  assert.equal(scaleLinear(4, 4, 0, 10)(4), 5); // degenerate domain -> midpoint
});

test('formatTick abbreviates thousands', () => {
  assert.equal(formatTick(5000), '5k');
  assert.equal(formatTick(42), '42');
});

test('toCSV escapes commas, quotes and newlines', () => {
  const csv = toCSV(['a', 'b'], [['x,y', 'say "hi"'], ['multi\nline', null]]);
  assert.equal(csv, 'a,b\n"x,y","say ""hi"""\n"multi\nline",');
});

test('cleanedCSV writes canonical typed values and can drop outlier rows', () => {
  const ds = parseDataset('when,amount\n2024-01-01,10\n2024-01-02,\n2024-01-03,999');
  assert.equal(
    cleanedCSV(ds),
    'when,amount\n2024-01-01,10\n2024-01-02,\n2024-01-03,999',
  );
  assert.equal(
    cleanedCSV(ds, { dropRowIndices: new Set([2]) }),
    'when,amount\n2024-01-01,10\n2024-01-02,',
  );
});

test('insights report contains summary, anomalies and forecast sections', () => {
  const ds = parseDataset(
    'month,revenue\n2024-01-01,10\n2024-02-01,11\n2024-03-01,12\n' +
      '2024-04-01,12\n2024-05-01,13\n2024-06-01,13\n2024-07-01,14\n2024-08-01,900',
  );
  const report = buildInsightsReport(
    ds,
    summarizeDataset(ds),
    detectDatasetAnomalies(ds),
    { columnName: 'revenue', result: forecastNext([10, 11, 12, 12, 13, 13, 14, 900], 2) },
  );
  assert.match(report, /# DataLens insights report/);
  assert.match(report, /8 rows × 2 columns/);
  assert.match(report, /## Anomalies/);
  assert.match(report, /900/);
  assert.match(report, /## Trend forecast \(simple linear model\)/);
});
