/**
 * Outlier detection for numeric columns.
 *
 * Two classic, explainable methods:
 *  - IQR: values below Q1 - 1.5*IQR or above Q3 + 1.5*IQR (Tukey fences).
 *  - Z-score: values more than `threshold` standard deviations from the mean.
 *
 * Every flagged point carries a plain-language explanation so the UI can
 * say *why* a row was highlighted, not just that it was.
 */

import { mean, quantile, stdDev } from './stats.js';

/**
 * @param {Array<number|null>} values
 * @param {{method?: 'iqr'|'zscore', threshold?: number}} [options]
 * @returns {{method: string, outliers: Array<{index:number, value:number,
 *   reason:string}>, bounds: object}}
 */
export function detectOutliers(values, options = {}) {
  const method = options.method ?? 'iqr';
  const entries = values
    .map((value, index) => ({ value, index }))
    .filter((e) => typeof e.value === 'number' && Number.isFinite(e.value));

  if (entries.length < 4) {
    return {
      method,
      outliers: [],
      bounds: {},
      note: 'Need at least 4 numeric values to detect outliers.',
    };
  }
  const nums = entries.map((e) => e.value);

  if (method === 'zscore') {
    const threshold = options.threshold ?? 3;
    const m = mean(nums);
    const sd = stdDev(nums);
    if (!sd) return { method, outliers: [], bounds: { mean: m, std: 0 }, note: 'No variation.' };
    const outliers = entries
      .map((e) => ({ ...e, z: (e.value - m) / sd }))
      .filter((e) => Math.abs(e.z) > threshold)
      .map((e) => ({
        index: e.index,
        value: e.value,
        reason:
          `z-score ${e.z.toFixed(2)} — more than ${threshold} standard deviations ` +
          `from the mean (${format(m)} ± ${format(sd)})`,
      }));
    return { method, outliers, bounds: { mean: m, std: sd, threshold } };
  }

  // IQR (default)
  const k = options.threshold ?? 1.5;
  const q1 = quantile(nums, 0.25);
  const q3 = quantile(nums, 0.75);
  const iqr = q3 - q1;
  const lower = q1 - k * iqr;
  const upper = q3 + k * iqr;
  const outliers = entries
    .filter((e) => e.value < lower || e.value > upper)
    .map((e) => ({
      index: e.index,
      value: e.value,
      reason:
        e.value > upper
          ? `above the upper fence ${format(upper)} (Q3 ${format(q3)} + ${k}×IQR ${format(iqr)})`
          : `below the lower fence ${format(lower)} (Q1 ${format(q1)} − ${k}×IQR ${format(iqr)})`,
    }));
  return { method, outliers, bounds: { q1, q3, iqr, lower, upper, k } };
}

/**
 * Run detection over every numeric column of a dataset.
 * @returns {{byColumn: Array<{column:object, result:object}>,
 *            rowIndices: Set<number>, total: number}}
 */
export function detectDatasetAnomalies(dataset, options = {}) {
  const byColumn = [];
  const rowIndices = new Set();
  let total = 0;
  for (const col of dataset.columns) {
    if (col.type !== 'number') continue;
    const result = detectOutliers(
      dataset.rows.map((r) => r[col.index]),
      options,
    );
    byColumn.push({ column: col, result });
    total += result.outliers.length;
    for (const o of result.outliers) rowIndices.add(o.index);
  }
  return { byColumn, rowIndices, total };
}

function format(n) {
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2);
}
