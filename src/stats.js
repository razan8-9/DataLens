/**
 * Descriptive statistics. Pure functions over plain arrays so they can be
 * unit-tested in Node and reused by the UI, the exporter and the preview
 * generator.
 */

export function numericValues(values) {
  return values.filter((v) => typeof v === 'number' && Number.isFinite(v));
}

export function mean(values) {
  const nums = numericValues(values);
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function median(values) {
  return quantile(values, 0.5);
}

/** Linear-interpolation quantile (the common "type 7" definition). */
export function quantile(values, q) {
  const nums = numericValues(values).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  const pos = (nums.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return nums[base + 1] !== undefined
    ? nums[base] + rest * (nums[base + 1] - nums[base])
    : nums[base];
}

/** Sample standard deviation (n - 1 denominator); 0 for a single value. */
export function stdDev(values) {
  const nums = numericValues(values);
  if (nums.length === 0) return null;
  if (nums.length === 1) return 0;
  const m = mean(nums);
  const variance = nums.reduce((sum, v) => sum + (v - m) ** 2, 0) / (nums.length - 1);
  return Math.sqrt(variance);
}

export function topValues(values, limit = 5) {
  const counts = new Map();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const key = v instanceof Date ? v.toISOString().slice(0, 10) : v;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)))
    .slice(0, limit);
}

/**
 * Summarize one column.
 * @param {Array} values typed values (null = missing)
 * @param {string} type 'number' | 'date' | 'boolean' | 'string'
 */
export function summarizeColumn(values, type) {
  const count = values.filter((v) => v !== null && v !== undefined).length;
  const summary = {
    type,
    count,
    missing: values.length - count,
    missingPct: values.length === 0 ? 0 : ((values.length - count) / values.length) * 100,
    unique: new Set(
      values
        .filter((v) => v !== null && v !== undefined)
        .map((v) => (v instanceof Date ? v.getTime() : v)),
    ).size,
    top: topValues(values),
    mean: null,
    median: null,
    std: null,
    min: null,
    max: null,
    q1: null,
    q3: null,
  };
  if (type === 'number') {
    const nums = numericValues(values);
    if (nums.length > 0) {
      summary.mean = mean(nums);
      summary.median = median(nums);
      summary.std = stdDev(nums);
      summary.min = Math.min(...nums);
      summary.max = Math.max(...nums);
      summary.q1 = quantile(nums, 0.25);
      summary.q3 = quantile(nums, 0.75);
    }
  } else if (type === 'date') {
    const times = values.filter((v) => v instanceof Date).map((v) => v.getTime());
    if (times.length > 0) {
      summary.min = new Date(Math.min(...times));
      summary.max = new Date(Math.max(...times));
    }
  }
  return summary;
}

export function summarizeDataset(dataset) {
  return dataset.columns.map((col) =>
    summarizeColumn(
      dataset.rows.map((r) => r[col.index]),
      col.type,
    ),
  );
}

/** Equal-width histogram bins. Returns [{start, end, count}]. */
export function histogramBins(values, binCount = 12) {
  const nums = numericValues(values);
  if (nums.length === 0) return [];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (min === max) return [{ start: min, end: max, count: nums.length }];
  const width = (max - min) / binCount;
  const bins = Array.from({ length: binCount }, (_, i) => ({
    start: min + i * width,
    end: min + (i + 1) * width,
    count: 0,
  }));
  for (const v of nums) {
    const idx = Math.min(binCount - 1, Math.floor((v - min) / width));
    bins[idx].count += 1;
  }
  return bins;
}

/**
 * Aggregate a numeric column by a categorical column (sum), sorted desc.
 * Used for bar charts. Returns [{label, value, count}].
 */
export function aggregateBy(dataset, groupIndex, valueIndex, limit = 20) {
  const groups = new Map();
  for (const row of dataset.rows) {
    const key = row[groupIndex];
    const value = row[valueIndex];
    if (key === null || key === undefined || typeof value !== 'number') continue;
    const label = key instanceof Date ? key.toISOString().slice(0, 10) : String(key);
    const entry = groups.get(label) ?? { label, value: 0, count: 0 };
    entry.value += value;
    entry.count += 1;
    groups.set(label, entry);
  }
  return [...groups.values()].sort((a, b) => b.value - a.value).slice(0, limit);
}
