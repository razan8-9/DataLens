import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mean,
  median,
  quantile,
  stdDev,
  summarizeColumn,
  histogramBins,
  aggregateBy,
} from '../src/stats.js';
import { parseDataset } from '../src/parser.js';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} !~= ${expected}`);

test('mean / median / quantile known values', () => {
  close(mean([1, 2, 3, 4]), 2.5);
  close(median([3, 1, 2]), 2);
  close(median([1, 2, 3, 4]), 2.5);
  close(quantile([1, 2, 3, 4], 0.25), 1.75);
  close(quantile([1, 2, 3, 4], 0.75), 3.25);
  assert.equal(mean([]), null);
  assert.equal(median([null]), null);
});

test('sample standard deviation known value', () => {
  // Classic example: mean 5, sample std = sqrt(32/7) ≈ 2.138
  close(stdDev([2, 4, 4, 4, 5, 5, 7, 9]), Math.sqrt(32 / 7));
  assert.equal(stdDev([7]), 0);
  assert.equal(stdDev([]), null);
});

test('summarizeColumn counts missing/unique and numeric stats', () => {
  const s = summarizeColumn([10, 20, null, 20, 40], 'number');
  assert.equal(s.count, 4);
  assert.equal(s.missing, 1);
  close(s.missingPct, 20);
  assert.equal(s.unique, 3);
  close(s.mean, 22.5);
  close(s.median, 20);
  assert.equal(s.min, 10);
  assert.equal(s.max, 40);
  assert.deepEqual(s.top[0], { value: 20, count: 2 });
});

test('summarizeColumn for strings has top values, no numeric stats', () => {
  const s = summarizeColumn(['a', 'b', 'a', null], 'string');
  assert.equal(s.unique, 2);
  assert.equal(s.mean, null);
  assert.deepEqual(s.top[0], { value: 'a', count: 2 });
});

test('histogram bins cover all values including the max', () => {
  const bins = histogramBins([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
  assert.equal(bins.length, 5);
  assert.equal(bins.reduce((sum, b) => sum + b.count, 0), 11);
  assert.deepEqual(histogramBins([5, 5, 5]), [{ start: 5, end: 5, count: 3 }]);
  assert.deepEqual(histogramBins([]), []);
});

test('aggregateBy sums a numeric column per category, sorted desc', () => {
  const ds = parseDataset('region,revenue\nNorth,10\nSouth,5\nNorth,7\nSouth,');
  const agg = aggregateBy(ds, 0, 1);
  assert.deepEqual(agg, [
    { label: 'North', value: 17, count: 2 },
    { label: 'South', value: 5, count: 1 },
  ]);
});
