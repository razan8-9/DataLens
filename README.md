# DataLens — CSV Data Explorer & Insights

Drop in a CSV file and immediately see what is in it: column types, summary
statistics, charts, outliers (with explanations), and a simple trend
forecast. Everything runs locally in the browser — the file never leaves
the page. Pure JavaScript, **zero dependencies, no build step**.

![App preview](preview/app-preview.svg)

*App preview rendered from the built-in sample dataset by the app's own
parser / stats / anomaly / forecast modules
(`node scripts/generate-preview.mjs`).*

## Why I built this

Most "quick look at this spreadsheet" questions don't need a notebook or a
BI tool — they need types, distributions, obvious outliers, and a chart in
under a minute. DataLens is that first look, and a deliberate exercise in
writing the underlying pieces by hand (CSV state machine, statistics,
regression, canvas charting) instead of pulling in libraries, so the
fundamentals are visible in the code.

## Features

- **Load data three ways** — drag & drop, file picker, or paste CSV text.
  A built-in synthetic sample dataset (monthly sales by region/product,
  216 rows) loads on start so the app demos instantly. It contains two
  planted revenue outliers and a few missing values on purpose.
- **Robust CSV parser** — quoted fields, commas/newlines inside quotes,
  escaped quotes (`""`), CRLF/CR/LF, BOM, and auto-detected comma /
  semicolon / tab / pipe delimiters. Ragged rows are padded/dropped with
  warnings instead of crashing.
- **Type inference** — number / date (ISO-like) / boolean / string per
  column (≥90% of non-missing values must parse), with missing-value
  tokens (`NA`, `null`, `-`, …) handled throughout.
- **Summary statistics** per column: count, missing (+ %), unique,
  mean, median, sample standard deviation, min/max, quartiles, top values.
- **Charts on `<canvas>`, hand-drawn** — bar (sum by category), line,
  scatter, histogram; pick X/Y columns; outlier points highlighted red.
  Axes use "nice" 1/2/5×10ⁿ ticks.
- **Anomaly detection** — Tukey IQR fences or z-score, per numeric
  column, every flagged value explained in plain language
  ("above the upper fence 65,767 (Q3 42,965 + 1.5×IQR 15,201)").
  Flagged rows are highlighted in the table and can be filtered to.
- **Trend forecast** — ordinary least-squares linear regression projected
  N steps ahead (aggregated per date column when one exists), with slope,
  R² and a fit-quality label. Explicitly a *simple* model: no seasonality.
  On the sample data R² is 0.337 — the app says "weak fit" rather than
  pretending the projection is trustworthy.
- **Data table** — click-to-sort headers (missing values always last),
  global search, per-column contains-filter, anomalies-only toggle, and
  pagination so large files stay responsive.
- **Export** — cleaned CSV (canonical typed values, ISO dates, empty
  rows dropped; optionally without outlier rows) and a Markdown insights
  report with the summary table, anomalies and forecast.

## Architecture

The computation is separated from the DOM, so every core module is a set
of pure functions that runs identically in the browser and in Node tests:

```
index.html            page structure
styles.css            styling (no framework)
src/
  parser.js           CSV state machine, delimiter detection, type inference
  stats.js            mean/median/quantiles/std, column summaries, histogram, group-by
  anomaly.js          IQR + z-score outlier detection with explanations
  forecast.js         linear regression, next-N projection, R²
  charts.js           canvas bar/line/scatter/histogram, nice-tick axes
  exporter.js         cleaned CSV + Markdown insights report
  sampleData.js       deterministic synthetic sample dataset
  ui/app.js           DOM state and events only — no computation
tests/                Node built-in test runner, known-value assertions
scripts/
  smoke.mjs           headless end-to-end run: parse → stats → anomalies → forecast
  generate-preview.mjs  renders preview/app-preview.svg from the sample data
  render-preview-raster.py  optional PNG/GIF render of the same numbers (Pillow)
```

## Run it

No install needed. ES modules require serving over HTTP (opening
`index.html` via `file://` will block module imports in most browsers):

```bash
npm start            # python3 -m http.server 8000
# then open http://localhost:8000
```

Any static file server works (`npx serve .`, VS Code Live Server, …).

## Test it

```bash
npm test             # node --test tests/*.test.js  (35 tests, Node ≥ 18)
npm run smoke        # headless pipeline over the sample dataset, with assertions
```

Tests assert known values, e.g. the sample standard deviation of
`[2,4,4,4,5,5,7,9]`, regression recovering `y = 2x + 3` with R² = 1,
IQR fences on a hand-computed example, and quoted-field CSV edge cases.

## What this demonstrates

- Parsing and data-cleaning fundamentals: a hand-written state machine,
  defensive handling of ragged/missing data, type inference with a
  confidence threshold.
- Applied statistics with honest communication: quartiles, IQR fences,
  z-scores, regression with R² — and labeling a weak model as weak.
- Software structure: pure, separately testable modules; a thin UI layer;
  zero-dependency canvas rendering with devicePixelRatio handling.
- Testing discipline: known-value unit tests plus an end-to-end smoke
  script, both runnable with a single command and no setup.

## Known limitations / next steps

- Dates: ISO-like formats only (`YYYY-MM-DD`, `YYYY/MM/DD`); ambiguous
  `DD/MM/YYYY` is intentionally not guessed.
- Forecast is a straight line — no seasonality, confidence intervals, or
  outlier-robust fitting yet (a Theil–Sen or Holt-Winters option would be
  a natural next step).
- Table uses pagination rather than true virtualization; very wide files
  scroll horizontally.
- Charts have no tooltips/zoom yet; adding hover crosshairs is planned.
- Numbers with currency symbols or percent signs are treated as strings.

## License

MIT — see [LICENSE](LICENSE).
