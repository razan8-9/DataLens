/**
 * DataLens UI layer. All computation lives in the pure modules
 * (../parser.js, ../stats.js, ../anomaly.js, ../forecast.js,
 * ../charts.js, ../exporter.js); this file only owns DOM state and events.
 */

import { parseDataset, formatValue } from '../parser.js';
import { summarizeDataset, aggregateBy, histogramBins } from '../stats.js';
import { detectDatasetAnomalies } from '../anomaly.js';
import { forecastNext } from '../forecast.js';
import {
  drawBarChart,
  drawLineChart,
  drawScatterChart,
  drawHistogram,
} from '../charts.js';
import { cleanedCSV, buildInsightsReport } from '../exporter.js';
import { SAMPLE_CSV, SAMPLE_DESCRIPTION } from '../sampleData.js';

const $ = (id) => document.getElementById(id);

const state = {
  dataset: null,
  sourceName: '',
  summaries: [],
  anomalies: null,
  forecast: null, // {columnName, result}
  sort: { column: null, direction: 1 },
  page: 0,
};

function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n) {
  if (n === null || n === undefined) return '—';
  if (n instanceof Date) return n.toISOString().slice(0, 10);
  return n.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/* ---------------- loading ---------------- */

function loadCSV(text, sourceName) {
  try {
    state.dataset = parseDataset(text);
  } catch (err) {
    $('dataset-info').textContent = `Could not parse CSV: ${err.message}`;
    return;
  }
  state.sourceName = sourceName;
  state.sort = { column: null, direction: 1 };
  state.page = 0;
  const { rows, columns, warnings } = state.dataset;
  $('dataset-info').textContent =
    `${sourceName}: ${rows.length} rows × ${columns.length} columns ` +
    `(${columns.map((c) => `${c.name}: ${c.type}`).join(', ')})`;
  $('parse-warnings').textContent = warnings.slice(0, 5).join('\n');
  populateColumnSelectors();
  refresh();
}

function populateColumnSelectors() {
  const { columns } = state.dataset;
  const numeric = columns.filter((c) => c.type === 'number');
  const fill = (select, cols, preferred) => {
    select.innerHTML = cols
      .map((c) => `<option value="${c.index}">${escapeHTML(c.name)} (${c.type})</option>`)
      .join('');
    if (preferred !== undefined) select.value = String(preferred);
  };
  const firstCat = columns.find((c) => c.type === 'string' || c.type === 'date') ?? columns[0];
  const revenueLike =
    numeric.find((c) => /revenue|sales|amount|total/i.test(c.name)) ?? numeric[0];
  fill($('chart-x'), columns, firstCat?.index);
  fill($('chart-y'), numeric.length ? numeric : columns, revenueLike?.index);
  fill($('forecast-column'), numeric.length ? numeric : columns, revenueLike?.index);
  $('filter-column').innerHTML =
    '<option value="">(any column)</option>' +
    columns
      .map((c) => `<option value="${c.index}">${escapeHTML(c.name)}</option>`)
      .join('');
}

/* ---------------- refresh pipeline ---------------- */

function refresh() {
  if (!state.dataset) return;
  state.summaries = summarizeDataset(state.dataset);
  state.anomalies = detectDatasetAnomalies(state.dataset, {
    method: $('anomaly-method').value,
  });
  renderStats();
  renderAnomalies();
  renderChart();
  renderForecast();
  renderTable();
}

function renderStats() {
  const tbody = $('stats-table').querySelector('tbody');
  tbody.innerHTML = state.dataset.columns
    .map((col, i) => {
      const s = state.summaries[i];
      const top = s.top
        .map((t) => `${escapeHTML(formatValue(t.value))} (${t.count}×)`)
        .join(', ');
      return `<tr>
        <td><strong>${escapeHTML(col.name)}</strong></td>
        <td><span class="type-tag">${col.type}</span></td>
        <td>${s.count}</td>
        <td>${s.missing} (${s.missingPct.toFixed(1)}%)</td>
        <td>${s.unique}</td>
        <td>${fmtNum(s.mean)}</td><td>${fmtNum(s.median)}</td><td>${fmtNum(s.std)}</td>
        <td>${fmtNum(s.min)}</td><td>${fmtNum(s.max)}</td>
        <td>${top || '—'}</td></tr>`;
    })
    .join('');
}

function renderAnomalies() {
  const box = $('anomaly-results');
  const { total, rowIndices, byColumn } = state.anomalies;
  if (total === 0) {
    box.innerHTML =
      '<p class="none">No outliers detected in numeric columns with this method.</p>';
    return;
  }
  const items = [];
  for (const { column, result } of byColumn) {
    for (const o of result.outliers) {
      items.push(
        `<li><strong>${escapeHTML(column.name)}</strong>, row ${o.index + 1}: ` +
          `${fmtNum(o.value)} — ${escapeHTML(o.reason)}.</li>`,
      );
    }
  }
  box.innerHTML =
    `<p><strong>${total} outlier value(s)</strong> across ${rowIndices.size} row(s). ` +
    'Flagged rows are highlighted in the table and chart.</p>' +
    `<ul>${items.slice(0, 50).join('')}</ul>` +
    (items.length > 50 ? `<p class="muted">…and ${items.length - 50} more.</p>` : '');
}

/* ---------------- charts ---------------- */

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || canvas.parentElement.clientWidth - 40;
  const cssHeight = Number(canvas.getAttribute('height')) || 320;
  canvas.width = cssWidth * dpr;
  canvas.height = cssHeight * dpr;
  canvas.style.height = `${cssHeight}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: cssWidth, height: cssHeight };
}

function outlierRowsFor(columnIndex) {
  const entry = state.anomalies.byColumn.find((e) => e.column.index === columnIndex);
  return new Set(entry ? entry.result.outliers.map((o) => o.index) : []);
}

function renderChart() {
  const { dataset } = state;
  const type = $('chart-type').value;
  const xIndex = Number($('chart-x').value);
  const yIndex = Number($('chart-y').value);
  const xCol = dataset.columns[xIndex];
  const yCol = dataset.columns[yIndex];
  const { ctx, width, height } = setupCanvas($('chart'));
  const note = $('chart-note');
  if (!xCol || !yCol) return;

  if (type === 'bar') {
    const items = aggregateBy(dataset, xIndex, yIndex);
    drawBarChart(ctx, width, height, items, { xLabel: xCol.name, yLabel: `sum of ${yCol.name}` });
    note.textContent = `Sum of ${yCol.name} grouped by ${xCol.name} (top ${items.length} groups).`;
  } else if (type === 'histogram') {
    const bins = histogramBins(dataset.rows.map((r) => r[yIndex]));
    drawHistogram(ctx, width, height, bins, { xLabel: yCol.name });
    note.textContent = `Distribution of ${yCol.name} across ${bins.length} bins.`;
  } else if (type === 'scatter') {
    const outliers = outlierRowsFor(yIndex);
    const points = dataset.rows
      .map((row, i) => ({ x: row[xIndex], y: row[yIndex], outlier: outliers.has(i) }))
      .filter((p) => typeof p.x === 'number' && typeof p.y === 'number');
    drawScatterChart(ctx, width, height, points, { xLabel: xCol.name, yLabel: yCol.name });
    note.textContent =
      points.length === 0
        ? 'Scatter needs two numeric columns — pick a numeric X column.'
        : `${points.length} points; red points are outliers in ${yCol.name}.`;
  } else {
    // line: y over row order, labeled by x column; aggregate by x when x repeats
    const outliers = outlierRowsFor(yIndex);
    const aggregated = aggregateBy(dataset, xIndex, yIndex, 500)
      .slice()
      .sort((a, b) => String(a.label).localeCompare(String(b.label)));
    const useAggregated = aggregated.length < dataset.rows.length && xCol.type !== 'number';
    const points = useAggregated
      ? aggregated.map((d, i) => ({ x: i, y: d.value, label: d.label }))
      : dataset.rows.map((row, i) => ({
          x: i,
          y: row[yIndex],
          label: formatValue(row[xIndex]),
          outlier: outliers.has(i),
        }));
    drawLineChart(ctx, width, height, points, { xLabel: xCol.name, yLabel: yCol.name });
    note.textContent = useAggregated
      ? `Sum of ${yCol.name} per ${xCol.name}, in ${xCol.name} order.`
      : `${yCol.name} in row order; red points are outliers.`;
  }
}

function renderForecast() {
  const columnIndex = Number($('forecast-column').value);
  const col = state.dataset.columns[columnIndex];
  const steps = Math.min(36, Math.max(1, Number($('forecast-steps').value) || 6));
  const { ctx, width, height } = setupCanvas($('forecast-chart'));
  const box = $('forecast-results');
  if (!col || col.type !== 'number') {
    box.innerHTML = '<p class="muted">Pick a numeric column to forecast.</p>';
    state.forecast = null;
    return;
  }
  // Aggregate by the first date column when present (e.g. monthly totals),
  // otherwise forecast the raw series in row order.
  const dateCol = state.dataset.columns.find((c) => c.type === 'date');
  let series;
  let labels;
  let basis;
  if (dateCol) {
    const grouped = aggregateBy(state.dataset, dateCol.index, columnIndex, 10000)
      .slice()
      .sort((a, b) => a.label.localeCompare(b.label));
    series = grouped.map((d) => d.value);
    labels = grouped.map((d) => d.label);
    basis = `total ${col.name} per ${dateCol.name}`;
  } else {
    series = state.dataset.rows.map((r) => r[columnIndex]);
    labels = series.map((_, i) => String(i + 1));
    basis = `${col.name} in row order`;
  }
  const result = forecastNext(series, steps);
  state.forecast = result ? { columnName: `${col.name} (${basis})`, result } : null;
  if (!result) {
    box.innerHTML = '<p class="muted">Not enough numeric data to fit a trend.</p>';
    return;
  }
  drawLineChart(
    ctx,
    width,
    height,
    series.map((y, i) => ({ x: i, y, label: labels[i] })),
    {
      xLabel: basis,
      yLabel: col.name,
      forecastPoints: result.points.map((p) => ({ x: p.x, y: p.value })),
    },
  );
  box.innerHTML =
    `<p>${escapeHTML(result.explanation)}</p>` +
    '<ul>' +
    result.points
      .map((p) => `<li>+${p.step}: <strong>${fmtNum(p.value)}</strong></li>`)
      .join('') +
    '</ul>';
}

/* ---------------- table ---------------- */

function visibleRowIndices() {
  const { dataset } = state;
  const search = $('table-search').value.trim().toLowerCase();
  const filterColumn = $('filter-column').value;
  const filterValue = $('filter-value').value.trim().toLowerCase();
  const anomaliesOnly = $('anomalies-only').checked;
  let indices = dataset.rows.map((_, i) => i);
  if (anomaliesOnly) indices = indices.filter((i) => state.anomalies.rowIndices.has(i));
  if (search) {
    indices = indices.filter((i) =>
      dataset.rows[i].some((v) => formatValue(v).toLowerCase().includes(search)),
    );
  }
  if (filterColumn !== '' && filterValue) {
    const ci = Number(filterColumn);
    indices = indices.filter((i) =>
      formatValue(dataset.rows[i][ci]).toLowerCase().includes(filterValue),
    );
  }
  if (state.sort.column !== null) {
    const ci = state.sort.column;
    const dir = state.sort.direction;
    indices.sort((a, b) => {
      const va = dataset.rows[a][ci];
      const vb = dataset.rows[b][ci];
      if (va === null && vb === null) return 0;
      if (va === null) return 1; // missing always last
      if (vb === null) return -1;
      const ka = va instanceof Date ? va.getTime() : va;
      const kb = vb instanceof Date ? vb.getTime() : vb;
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * dir;
    });
  }
  return indices;
}

function renderTable() {
  const { dataset } = state;
  const thead = $('data-table').querySelector('thead');
  thead.innerHTML =
    '<tr><th>#</th>' +
    dataset.columns
      .map((col) => {
        const arrow =
          state.sort.column === col.index
            ? state.sort.direction === 1
              ? ' ▲'
              : ' ▼'
            : '';
        return `<th data-column="${col.index}" title="Sort by ${escapeHTML(col.name)}">` +
          `${escapeHTML(col.name)}${arrow} <span class="type-tag">${col.type}</span></th>`;
      })
      .join('') +
    '</tr>';
  thead.querySelectorAll('th[data-column]').forEach((th) => {
    th.addEventListener('click', () => {
      const column = Number(th.dataset.column);
      if (state.sort.column === column) state.sort.direction *= -1;
      else state.sort = { column, direction: 1 };
      renderTable();
    });
  });

  const indices = visibleRowIndices();
  const pageSize = Number($('page-size').value);
  const pageCount = Math.max(1, Math.ceil(indices.length / pageSize));
  state.page = Math.min(state.page, pageCount - 1);
  const pageIndices = indices.slice(state.page * pageSize, (state.page + 1) * pageSize);

  $('data-table').querySelector('tbody').innerHTML = pageIndices
    .map((i) => {
      const cells = dataset.rows[i]
        .map((v) =>
          v === null
            ? '<td class="missing">missing</td>'
            : `<td>${escapeHTML(formatValue(v))}</td>`,
        )
        .join('');
      const cls = state.anomalies.rowIndices.has(i) ? ' class="outlier-row"' : '';
      return `<tr${cls}><td>${i + 1}</td>${cells}</tr>`;
    })
    .join('');
  $('page-info').textContent =
    `Page ${state.page + 1} of ${pageCount} · ${indices.length} row(s) match ` +
    `(of ${dataset.rows.length})`;
  $('page-prev').disabled = state.page === 0;
  $('page-next').disabled = state.page >= pageCount - 1;
}

/* ---------------- export ---------------- */

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------------- events ---------------- */

function init() {
  const dropZone = $('drop-zone');
  const fileInput = $('file-input');

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  for (const event of ['dragenter', 'dragover']) {
    dropZone.addEventListener(event, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragging');
    });
  }
  for (const event of ['dragleave', 'drop']) {
    dropZone.addEventListener(event, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragging');
    });
  }
  dropZone.addEventListener('drop', async (e) => {
    const file = e.dataTransfer.files[0];
    if (file) loadCSV(await file.text(), file.name);
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (file) loadCSV(await file.text(), file.name);
  });

  $('sample-btn').addEventListener('click', () => {
    loadCSV(SAMPLE_CSV, 'Built-in sample');
    $('parse-warnings').textContent = SAMPLE_DESCRIPTION;
  });
  $('paste-toggle').addEventListener('click', () => {
    const box = $('paste-box');
    box.hidden = !box.hidden;
    $('paste-toggle').setAttribute('aria-expanded', String(!box.hidden));
  });
  $('paste-load').addEventListener('click', () => {
    loadCSV($('paste-input').value, 'Pasted CSV');
  });

  $('anomaly-method').addEventListener('change', refresh);
  $('anomalies-only').addEventListener('change', () => {
    state.page = 0;
    renderTable();
  });
  for (const id of ['chart-type', 'chart-x', 'chart-y']) {
    $(id).addEventListener('change', renderChart);
  }
  for (const id of ['forecast-column', 'forecast-steps']) {
    $(id).addEventListener('change', renderForecast);
  }
  for (const id of ['table-search', 'filter-column', 'filter-value', 'page-size']) {
    $(id).addEventListener('input', () => {
      state.page = 0;
      renderTable();
    });
  }
  $('page-prev').addEventListener('click', () => {
    state.page = Math.max(0, state.page - 1);
    renderTable();
  });
  $('page-next').addEventListener('click', () => {
    state.page += 1;
    renderTable();
  });

  $('export-csv').addEventListener('click', () =>
    download('datalens-cleaned.csv', cleanedCSV(state.dataset), 'text/csv'),
  );
  $('export-csv-no-outliers').addEventListener('click', () =>
    download(
      'datalens-cleaned-no-outliers.csv',
      cleanedCSV(state.dataset, { dropRowIndices: state.anomalies.rowIndices }),
      'text/csv',
    ),
  );
  $('export-report').addEventListener('click', () =>
    download(
      'datalens-insights.md',
      buildInsightsReport(state.dataset, state.summaries, state.anomalies, state.forecast),
      'text/markdown',
    ),
  );

  window.addEventListener('resize', () => {
    renderChart();
    renderForecast();
  });

  // Demo instantly with the sample dataset.
  loadCSV(SAMPLE_CSV, 'Built-in sample');
  $('parse-warnings').textContent = SAMPLE_DESCRIPTION;
}

init();
