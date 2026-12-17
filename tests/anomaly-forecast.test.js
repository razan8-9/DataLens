import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectOutliers, detectDatasetAnomalies } from '../src/anomaly.js';
import { linearRegression, forecastNext, fitQuality } from '../src/forecast.js';
import { parseDataset } from '../src/parser.js';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} !~= ${expected}`);

test('IQR flags a clear high outlier and explains it', () => {
  const values = [10, 11, 12, 12, 13, 13, 14, 14, 15, 100];
  const { outliers, bounds } = detectOutliers(values, { method: 'iqr' });
  assert.equal(outliers.length, 1);
  assert.equal(outliers[0].index, 9);
  assert.equal(outliers[0].value, 100);
  assert.match(outliers[0].reason, /upper fence/);
  close(bounds.q1, 12);
  close(bounds.q3, 14);
  close(bounds.upper, 17);
});

test('IQR flags a low outlier; clean data has none', () => {
  const low = detectOutliers([-50, 10, 11, 12, 12, 13, 13, 14, 14, 15]);
  assert.deepEqual(low.outliers.map((o) => o.index), [0]);
  assert.match(low.outliers[0].reason, /lower fence/);
  assert.equal(detectOutliers([1, 2, 3, 4, 5, 6, 7, 8]).outliers.length, 0);
});

test('z-score flags values beyond the threshold', () => {
  const values = [...Array(30).fill(10), 11, 9, 10, 60];
  const { outliers } = detectOutliers(values, { method: 'zscore', threshold: 3 });
  assert.deepEqual(outliers.map((o) => o.index), [33]);
  assert.match(outliers[0].reason, /z-score/);
});

test('too few values / constant series produce no outliers', () => {
  assert.equal(detectOutliers([1, 100]).outliers.length, 0);
  assert.equal(detectOutliers([5, 5, 5, 5, 5], { method: 'zscore' }).outliers.length, 0);
  assert.equal(detectOutliers([null, null, 1, 2, 3, 4]).outliers.length, 0);
});

test('dataset anomalies collect flagged row indices across columns', () => {
  const ds = parseDataset(
    'a,b\n10,x\n11,x\n12,x\n12,x\n13,x\n13,x\n14,x\n14,x\n15,x\n500,x',
  );
  const result = detectDatasetAnomalies(ds);
  assert.equal(result.total, 1);
  assert.ok(result.rowIndices.has(9));
});

test('linear regression recovers a perfect line with R² = 1', () => {
  const model = linearRegression([0, 1, 2, 3], [3, 5, 7, 9]); // y = 2x + 3
  close(model.slope, 2);
  close(model.intercept, 3);
  close(model.r2, 1);
  close(model.predict(10), 23);
});

test('linear regression known noisy values', () => {
  // x: 1..4, y: 2,4,5,4 -> slope 0.7, intercept 2.0, R² = 0.7²·5/4.75
  const model = linearRegression([1, 2, 3, 4], [2, 4, 5, 4]);
  close(model.slope, 0.7);
  close(model.intercept, 2.0);
  close(model.r2, 0.5157894736842106);
});

test('forecastNext projects the next steps of a trending series', () => {
  const result = forecastNext([10, 12, 14, 16, 18], 3);
  assert.equal(result.direction, 'upward');
  assert.deepEqual(result.points.map((p) => p.value), [20, 22, 24]);
  assert.match(result.explanation, /R² = 1\.000/);
  assert.equal(forecastNext([42], 3), null);
});

test('forecastNext tolerates missing values in the series', () => {
  const result = forecastNext([10, null, 14, 16, 18], 2);
  assert.ok(result);
  close(result.model.slope, 2);
  assert.deepEqual(result.points.map((p) => p.value), [20, 22]);
});

test('fitQuality bands', () => {
  assert.equal(fitQuality(0.9), 'strong');
  assert.equal(fitQuality(0.6), 'moderate');
  assert.equal(fitQuality(0.3), 'weak');
  assert.equal(fitQuality(0.1), 'very weak');
});
