import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCSV,
  parseDataset,
  inferColumnType,
  detectDelimiter,
  isMissing,
} from '../src/parser.js';

test('parses basic CSV with header', () => {
  const { headers, records } = parseCSV('name,score\nAda,42\nGrace,37\n');
  assert.deepEqual(headers, ['name', 'score']);
  assert.deepEqual(records, [['Ada', '42'], ['Grace', '37']]);
});

test('quoted fields keep commas, newlines and escaped quotes', () => {
  const csv = 'name,note\n"Ada, A.","line one\nline ""two"""\nBob,plain';
  const { records } = parseCSV(csv);
  assert.equal(records[0][0], 'Ada, A.');
  assert.equal(records[0][1], 'line one\nline "two"');
  assert.deepEqual(records[1], ['Bob', 'plain']);
});

test('CRLF and CR line endings, BOM stripped', () => {
  const { headers, records } = parseCSV('\uFEFFa,b\r\n1,2\r3,4\n');
  assert.deepEqual(headers, ['a', 'b']);
  assert.deepEqual(records, [['1', '2'], ['3', '4']]);
});

test('semicolon and tab delimiters are detected', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t');
  const { records } = parseCSV('a;b\n1;2');
  assert.deepEqual(records, [['1', '2']]);
});

test('ragged rows are padded and warned about; blank headers filled', () => {
  const { headers, records, warnings } = parseCSV('a,,a\n1,2\n3,4,5,6');
  assert.deepEqual(headers, ['a', 'column_2', 'a_2']);
  assert.deepEqual(records[0], ['1', '2', '']);
  assert.deepEqual(records[1], ['3', '4', '5']);
  assert.equal(warnings.length, 2);
});

test('type inference: number, date, boolean, string', () => {
  assert.equal(inferColumnType(['1', '2.5', '-3', '']), 'number');
  assert.equal(inferColumnType(['2024-01-01', '2024-02-15']), 'date');
  assert.equal(inferColumnType(['true', 'false', 'yes']), 'boolean');
  assert.equal(inferColumnType(['red', 'blue', '2024-01-01']), 'string');
  assert.equal(inferColumnType(['', 'NA', 'null']), 'string');
});

test('buildDataset converts types and missing values to null', () => {
  const ds = parseDataset('when,amount,flag,label\n2024-03-01,1.5,true,x\n,NA,false,y');
  assert.deepEqual(ds.columns.map((c) => c.type), ['date', 'number', 'boolean', 'string']);
  assert.ok(ds.rows[0][0] instanceof Date);
  assert.equal(ds.rows[0][0].toISOString().slice(0, 10), '2024-03-01');
  assert.equal(ds.rows[0][1], 1.5);
  assert.equal(ds.rows[0][2], true);
  assert.equal(ds.rows[1][0], null);
  assert.equal(ds.rows[1][1], null);
});

test('invalid dates do not become dates', () => {
  assert.equal(inferColumnType(['2024-02-31', '2024-13-01']), 'string');
});

test('isMissing recognizes common tokens', () => {
  for (const v of ['', ' NA ', 'n/a', 'NULL', 'NaN', '-']) assert.ok(isMissing(v), v);
  for (const v of ['0', 'no', 'x']) assert.ok(!isMissing(v), v);
});
