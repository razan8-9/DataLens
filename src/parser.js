/**
 * CSV parsing and type inference.
 *
 * The parser is a small hand-written state machine (no dependencies). It
 * handles the parts of RFC 4180 that real-world files actually use:
 * quoted fields, escaped quotes (""), commas and newlines inside quotes,
 * CRLF / CR / LF line endings, a leading BOM, and auto-detection of
 * comma / semicolon / tab delimiters.
 */

export const MISSING_TOKENS = new Set([
  '',
  'na',
  'n/a',
  'null',
  'nan',
  'none',
  '-',
]);

export function isMissing(raw) {
  if (raw === null || raw === undefined) return true;
  return MISSING_TOKENS.has(String(raw).trim().toLowerCase());
}

/** Detect the delimiter from the first line, ignoring quoted sections. */
export function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|'];
  const counts = new Map(candidates.map((c) => [c, 0]));
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      break;
    } else if (!inQuotes && counts.has(ch)) {
      counts.set(ch, counts.get(ch) + 1);
    }
  }
  let best = ',';
  let bestCount = 0;
  for (const [delim, count] of counts) {
    if (count > bestCount) {
      best = delim;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Parse CSV text.
 *
 * @param {string} text raw CSV
 * @param {{delimiter?: string}} [options]
 * @returns {{headers: string[], records: string[][], delimiter: string,
 *            warnings: string[]}}
 *   `records` are raw string rows (header excluded), padded/truncated to
 *   the header width. Fully empty rows are skipped.
 */
export function parseCSV(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('parseCSV expects a string');
  const input = text.replace(/^\uFEFF/, '');
  const delimiter = options.delimiter ?? detectDelimiter(input);
  const warnings = [];
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldWasQuoted = false;

  const endField = () => {
    row.push(fieldWasQuoted ? field : field.trim());
    field = '';
    fieldWasQuoted = false;
  };
  const endRow = () => {
    endField();
    // Skip rows that are entirely empty (e.g. trailing newline).
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.trim() === '') {
      inQuotes = true;
      fieldWasQuoted = true;
      field = '';
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      endRow();
    } else if (ch === '\n') {
      endRow();
    } else {
      field += ch;
    }
  }
  if (inQuotes) warnings.push('Unterminated quoted field at end of file.');
  if (field !== '' || row.length > 0) endRow();

  if (rows.length === 0) {
    return { headers: [], records: [], delimiter, warnings: [...warnings, 'No rows found.'] };
  }

  // De-duplicate / fill blank header names so columns stay addressable.
  const seen = new Map();
  const headers = rows[0].map((h, idx) => {
    let name = h.trim() || `column_${idx + 1}`;
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (count > 0) name = `${name}_${count + 1}`;
    return name;
  });

  const records = rows.slice(1).map((r, idx) => {
    if (r.length !== headers.length) {
      warnings.push(
        `Row ${idx + 2} has ${r.length} fields, expected ${headers.length}; ` +
          (r.length < headers.length ? 'padded with missing values.' : 'extra fields dropped.'),
      );
    }
    const out = r.slice(0, headers.length);
    while (out.length < headers.length) out.push('');
    return out;
  });

  return { headers, records, delimiter, warnings };
}

const NUMBER_RE = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$|^[+-]?\.\d+([eE][+-]?\d+)?$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})([T ]\d{2}:\d{2}(:\d{2})?)?$/;
const SLASH_DATE_RE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
const BOOLEAN_TOKENS = new Map([
  ['true', true],
  ['false', false],
  ['yes', true],
  ['no', false],
]);

export function parseNumber(raw) {
  const cleaned = String(raw).trim().replace(/,/g, '');
  if (!NUMBER_RE.test(String(raw).trim())) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Parse an ISO-like date (YYYY-MM-DD or YYYY/MM/DD). Returns Date or null. */
export function parseDate(raw) {
  const s = String(raw).trim();
  const m = ISO_DATE_RE.exec(s) ?? SLASH_DATE_RE.exec(s);
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  // Reject overflow dates such as 2024-02-31 rolling into March.
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return date;
}

export function parseBoolean(raw) {
  const key = String(raw).trim().toLowerCase();
  return BOOLEAN_TOKENS.has(key) ? BOOLEAN_TOKENS.get(key) : null;
}

/**
 * Infer a column type from its raw values. A type wins when at least 90%
 * of the non-missing values parse as that type; otherwise 'string'.
 * Numbers are checked before dates so years stay numeric.
 */
export function inferColumnType(rawValues) {
  const present = rawValues.filter((v) => !isMissing(v));
  if (present.length === 0) return 'string';
  const ratio = (fn) => present.filter((v) => fn(v) !== null).length / present.length;
  if (ratio(parseBoolean) >= 0.9) return 'boolean';
  if (ratio(parseNumber) >= 0.9) return 'number';
  if (ratio(parseDate) >= 0.9) return 'date';
  return 'string';
}

/** Convert one raw cell to its typed value (null when missing/unparsable). */
export function convertValue(raw, type) {
  if (isMissing(raw)) return null;
  switch (type) {
    case 'number':
      return parseNumber(raw);
    case 'date':
      return parseDate(raw);
    case 'boolean':
      return parseBoolean(raw);
    default:
      return String(raw).trim();
  }
}

/**
 * Turn parsed CSV into a typed dataset:
 * { columns: [{name, type, index}], rows: Array<Array<typed|null>>,
 *   warnings: string[] }
 */
export function buildDataset(parsed) {
  const { headers, records } = parsed;
  const columns = headers.map((name, index) => ({
    name,
    index,
    type: inferColumnType(records.map((r) => r[index])),
  }));
  const rows = records.map((record) =>
    record.map((raw, i) => convertValue(raw, columns[i].type)),
  );
  return { columns, rows, warnings: parsed.warnings ?? [] };
}

export function parseDataset(text, options = {}) {
  return buildDataset(parseCSV(text, options));
}

/** Human-readable rendering of a typed cell (dates as YYYY-MM-DD). */
export function formatValue(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? value.toLocaleString('en-US')
      : value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  }
  return String(value);
}
