/**
 * Built-in sample dataset so the app demos instantly, with no file needed.
 *
 * Monthly sales by region and product, Jan 2024 – Jun 2025
 * (18 months × 4 regions × 3 products = 216 rows). Values are generated
 * deterministically from a simple formula (base demand × regional scale ×
 * seasonal wave × growth), with a few deliberately planted quirks so the
 * anomaly and missing-value features have something real to show:
 *  - two revenue spikes (a bulk order and a data-entry error),
 *  - a handful of missing discount values.
 *
 * This is synthetic demo data, not real sales figures.
 */

const REGIONS = [
  { name: 'North', scale: 1.15 },
  { name: 'Center', scale: 1.45 },
  { name: 'South', scale: 0.8 },
  { name: 'Haifa Bay', scale: 1.0 },
];

const PRODUCTS = [
  { name: 'Aurora Lamp', price: 129, baseUnits: 210 },
  { name: 'Drift Chair', price: 349, baseUnits: 95 },
  { name: 'Echo Speaker', price: 199, baseUnits: 150 },
];

const MONTHS = 18; // 2024-01 .. 2025-06

function monthLabel(offset) {
  const year = 2024 + Math.floor(offset / 12);
  const month = (offset % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function sampleRows() {
  const rows = [];
  for (let m = 0; m < MONTHS; m += 1) {
    const seasonal = 1 + 0.22 * Math.sin(((m % 12) / 12) * Math.PI * 2 - 0.6);
    const growth = 1 + m * 0.018;
    for (const region of REGIONS) {
      for (const product of PRODUCTS) {
        // Deterministic pseudo-variation (no Math.random: same data every load).
        const wobble =
          1 + 0.07 * Math.sin(m * 3.7 + region.scale * 10 + product.baseUnits / 40);
        let units = Math.round(product.baseUnits * region.scale * seasonal * growth * wobble);
        const discountPct = Math.round((4 + ((m + product.price) % 9)) * 10) / 10;
        let revenue = Math.round(units * product.price * (1 - discountPct / 100));

        // Planted quirks (see header comment).
        if (m === 14 && region.name === 'Center' && product.name === 'Echo Speaker') {
          units *= 4; // bulk order
          revenue = Math.round(units * product.price * 0.92);
        }
        if (m === 9 && region.name === 'South' && product.name === 'Aurora Lamp') {
          revenue *= 10; // data-entry error: extra zero
        }
        const discountMissing =
          (m % 6 === 2 && region.name === 'South' && product.name === 'Drift Chair') ||
          (m === 11 && region.name === 'North' && product.name === 'Aurora Lamp');

        rows.push({
          month: monthLabel(m),
          region: region.name,
          product: product.name,
          units,
          revenue,
          discount_pct: discountMissing ? '' : discountPct,
          on_promotion: discountPct >= 10 ? 'true' : 'false',
        });
      }
    }
  }
  return rows;
}

export const SAMPLE_CSV = (() => {
  const rows = sampleRows();
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const row of rows) lines.push(headers.map((h) => row[h]).join(','));
  return lines.join('\n');
})();

export const SAMPLE_DESCRIPTION =
  'Synthetic monthly sales by region and product (Jan 2024 – Jun 2025), ' +
  'generated in code — includes two planted revenue outliers and a few ' +
  'missing discount values so anomaly detection has something to find.';
