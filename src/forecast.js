/**
 * Simple trend forecast via ordinary least-squares linear regression.
 *
 * This is deliberately a *simple, explainable* model: it fits a straight
 * line to the series (x = position in the series) and projects it forward.
 * R² is reported so users can judge how well a straight line describes the
 * data at all — a low R² means "do not trust this projection".
 */

/**
 * @param {number[]} xs
 * @param {number[]} ys
 * @returns {{slope:number, intercept:number, r2:number, n:number,
 *            predict:(x:number)=>number} | null} null when not fittable
 */
export function linearRegression(xs, ys) {
  const pairs = xs
    .map((x, i) => [x, ys[i]])
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const n = pairs.length;
  if (n < 2) return null;
  const meanX = pairs.reduce((s, [x]) => s + x, 0) / n;
  const meanY = pairs.reduce((s, [, y]) => s + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - meanX) * (y - meanY);
    sxx += (x - meanX) ** 2;
    syy += (y - meanY) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2, n, predict: (x) => intercept + slope * x };
}

/**
 * Forecast the next `steps` values of a series. Missing values are skipped
 * for fitting but keep their position on the x axis.
 *
 * @param {Array<number|null>} series
 * @param {number} steps how many future points to project
 */
export function forecastNext(series, steps = 6) {
  const xs = series.map((_, i) => i);
  const ys = series.map((v) => (typeof v === 'number' ? v : NaN));
  const model = linearRegression(xs, ys);
  if (!model) return null;
  const startX = series.length;
  const points = Array.from({ length: steps }, (_, i) => ({
    x: startX + i,
    step: i + 1,
    value: model.predict(startX + i),
  }));
  const direction = model.slope > 0 ? 'upward' : model.slope < 0 ? 'downward' : 'flat';
  return {
    model,
    points,
    direction,
    explanation:
      `Linear trend over ${model.n} points: ${direction} by ` +
      `${Math.abs(model.slope).toFixed(3)} per step. ` +
      `R² = ${model.r2.toFixed(3)} (${fitQuality(model.r2)} fit for a straight line). ` +
      'Simple model — it ignores seasonality and outside factors.',
  };
}

export function fitQuality(r2) {
  if (r2 >= 0.8) return 'strong';
  if (r2 >= 0.5) return 'moderate';
  if (r2 >= 0.25) return 'weak';
  return 'very weak';
}
