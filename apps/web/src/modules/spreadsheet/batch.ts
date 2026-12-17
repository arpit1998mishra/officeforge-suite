/**
 * OfficeForge Suite - batch Excel utilities: merge, split, compare
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import ExcelJS from 'exceljs';
import { BRAND } from '@/config/brand';
import type { NamedBytes } from '@/lib/zip';
import { coerce, colName, parseDelimited } from './io';

export { zipFiles } from '@/lib/zip';
export type { NamedBytes };

const stem = (name: string) => name.replace(/\.[^.]+$/, '');

export async function loadWorkbook(file: NamedBytes): Promise<ExcelJS.Workbook> {
  const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  const wb = new ExcelJS.Workbook();
  if (ext === 'xlsx' || ext === 'xlsm') {
    await wb.xlsx.load(file.bytes.buffer as ArrayBuffer);
  } else if (ext === 'csv' || ext === 'tsv') {
    const rows = parseDelimited(new TextDecoder().decode(file.bytes), ext === 'tsv' ? '\t' : ',');
    wb.addWorksheet(stem(file.name).slice(0, 31) || 'Sheet1').addRows(rows.map((r) => r.map(coerce)));
  } else {
    throw new Error(`${file.name}: only .xlsx, .csv and .tsv files are supported here`);
  }
  return wb;
}

function newWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = `${BRAND.name} - ${BRAND.author} (${BRAND.websiteLabel})`;
  wb.created = new Date();
  return wb;
}

const toBytes = async (wb: ExcelJS.Workbook) => new Uint8Array(await wb.xlsx.writeBuffer());

/** Excel sheet names: at most 31 characters, none of \ / ? * [ ] :, unique per workbook. */
function sheetName(wb: ExcelJS.Workbook, wanted: string): string {
  const clean = wanted.replace(/[\\/?*[\]:]/g, ' ').trim() || 'Sheet';
  let name = clean.slice(0, 31);
  for (let n = 2; wb.getWorksheet(name); n++) {
    const suffix = ` (${n})`;
    name = clean.slice(0, 31 - suffix.length) + suffix;
  }
  return name;
}

function copySheet(src: ExcelJS.Worksheet, dstBook: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const dst = dstBook.addWorksheet(sheetName(dstBook, name), { properties: { ...src.properties }, views: src.views });
  src.columns?.forEach((col, i) => {
    const d = dst.getColumn(i + 1);
    if (col.width) d.width = col.width;
    if (col.hidden) d.hidden = true;
  });
  src.eachRow({ includeEmpty: true }, (row, r) => {
    const target = dst.getRow(r);
    if (row.height) target.height = row.height;
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const t = target.getCell(c);
      const v = cell.value as { sharedFormula?: string; result?: unknown } | null;
      // Shared-formula followers reference a master cell that may not copy first; write them as plain formulas.
      t.value = v && typeof v === 'object' && 'sharedFormula' in v ? ({ formula: cell.formula, result: v.result } as ExcelJS.CellFormulaValue) : cell.value;
      t.style = JSON.parse(JSON.stringify(cell.style));
    });
  });
  for (const ref of (src.model as unknown as { merges?: string[] }).merges ?? []) dst.mergeCells(ref);
  return dst;
}

/* --------------------------------------------------------------------- merge */

export type MergeMode = 'sheets' | 'stack';

export interface MergeResult {
  bytes: Uint8Array;
  sheets: number;
  rows: number;
}

function plainValue(cell: ExcelJS.Cell): ExcelJS.CellValue {
  const v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { result?: ExcelJS.CellValue; richText?: { text: string }[]; text?: string; error?: string };
    if (o.result !== undefined) return o.result;
    if (o.richText) return o.richText.map((p) => p.text).join('');
    if (o.text !== undefined) return o.text;
    if (o.error) return o.error;
    return null;
  }
  return v;
}

/**
 * 'sheets': every sheet of every file becomes a sheet of the output, formatting kept.
 * 'stack':  all rows are appended into one sheet; columns are matched by header name.
 */
export async function mergeWorkbooks(files: NamedBytes[], mode: MergeMode, addSourceColumn: boolean): Promise<MergeResult> {
  if (files.length < 2) throw new Error('Choose at least two files to merge');
  const out = newWorkbook();
  let sheets = 0;
  let rows = 0;

  if (mode === 'sheets') {
    for (const file of files) {
      const wb = await loadWorkbook(file);
      const single = wb.worksheets.length === 1;
      for (const ws of wb.worksheets) {
        copySheet(ws, out, single ? stem(file.name) : `${stem(file.name)} - ${ws.name}`);
        sheets++;
        rows += ws.actualRowCount;
      }
    }
    return { bytes: await toBytes(out), sheets, rows };
  }

  const headers: string[] = [];
  const records: Record<string, ExcelJS.CellValue>[] = [];
  for (const file of files) {
    const wb = await loadWorkbook(file);
    for (const ws of wb.worksheets) {
      if (ws.actualRowCount === 0) continue;
      sheets++;
      let local: string[] | null = null;
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells: ExcelJS.CellValue[] = [];
        row.eachCell({ includeEmpty: true }, (cell, c) => (cells[c - 1] = plainValue(cell)));
        if (!local) {
          local = cells.map((h, i) => (h === null || h === undefined || h === '' ? `Column ${i + 1}` : String(h)));
          for (const h of local) if (!headers.includes(h)) headers.push(h);
          return;
        }
        const rec: Record<string, ExcelJS.CellValue> = {};
        local.forEach((h, i) => (rec[h] = cells[i] ?? null));
        if (addSourceColumn) rec['\u0000source'] = wb.worksheets.length > 1 ? `${file.name} / ${ws.name}` : file.name;
        records.push(rec);
      });
    }
  }
  const ws = out.addWorksheet('Merged');
  const head = addSourceColumn ? [...headers, 'Source file'] : headers;
  ws.addRow(head).font = { bold: true };
  for (const rec of records) ws.addRow([...headers.map((h) => rec[h] ?? null), ...(addSourceColumn ? [rec['\u0000source']] : [])]);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.columns.forEach((col, i) => (col.width = Math.min(40, Math.max(10, head[i].length + 4))));
  return { bytes: await toBytes(out), sheets, rows: records.length };
}

/* --------------------------------------------------------------------- split */

export async function splitWorkbook(file: NamedBytes): Promise<NamedBytes[]> {
  const wb = await loadWorkbook(file);
  if (wb.worksheets.length < 2) throw new Error('This workbook has only one sheet, so there is nothing to split');
  const out: NamedBytes[] = [];
  const used = new Set<string>();
  for (const ws of wb.worksheets) {
    const single = newWorkbook();
    copySheet(ws, single, ws.name);
    let name = `${stem(file.name)} - ${ws.name.replace(/[\\/:*?"<>|]+/g, '_')}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem(file.name)} - ${ws.name} (${n})`;
    used.add(name.toLowerCase());
    out.push({ name: `${name}.xlsx`, bytes: await toBytes(single) });
  }
  return out;
}

/* ------------------------------------------------------------------- compare */

export type ChangeKind = 'changed' | 'added' | 'removed';
export interface CellDiff {
  cell: string;
  kind: ChangeKind;
  before: string;
  after: string;
}
export interface CompareResult {
  diffs: CellDiff[];
  counts: Record<ChangeKind, number>;
  cellsCompared: number;
  /** Workbook with the second sheet highlighted plus a change list. */
  report: Uint8Array;
}

function comparable(cell: ExcelJS.Cell): string {
  if (cell.formula) return `=${cell.formula}`;
  const v = plainValue(cell);
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

const FILL: Record<ChangeKind, string> = { changed: 'FFFFE08A', added: 'FFB7E4C7', removed: 'FFF5B7B1' };

export async function compareSheets(a: ExcelJS.Worksheet, b: ExcelJS.Worksheet, labelA: string, labelB: string): Promise<CompareResult> {
  const rows = Math.max(a.rowCount, b.rowCount);
  const cols = Math.max(a.columnCount, b.columnCount);
  const out = newWorkbook();
  const view = copySheet(b, out, 'Differences');
  const diffs: CellDiff[] = [];
  const counts: Record<ChangeKind, number> = { changed: 0, added: 0, removed: 0 };

  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const before = comparable(a.getCell(r, c));
      const after = comparable(b.getCell(r, c));
      if (before === after) continue;
      const kind: ChangeKind = before === '' ? 'added' : after === '' ? 'removed' : 'changed';
      counts[kind]++;
      diffs.push({ cell: `${colName(c - 1)}${r}`, kind, before, after });
      const cell = view.getCell(r, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[kind] } };
      if (kind === 'removed') {
        cell.value = before;
        cell.font = { ...cell.font, strike: true, color: { argb: 'FF9D1F0F' } };
      }
      cell.note = kind === 'added' ? `Added. Not in ${labelA}.` : kind === 'removed' ? `Removed. Was: ${before}` : `Changed. Was: ${before}`;
    }
  }

  const list = out.addWorksheet('Change list');
  list.addRow(['Cell', 'Change', `Before (${labelA})`, `After (${labelB})`]).font = { bold: true };
  for (const d of diffs) {
    const row = list.addRow([d.cell, d.kind, d.before, d.after]);
    row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[d.kind] } };
  }
  list.columns = [{ width: 10 }, { width: 12 }, { width: 44 }, { width: 44 }];
  list.views = [{ state: 'frozen', ySplit: 1 }];

  return { diffs, counts, cellsCompared: rows * cols, report: await toBytes(out) };
}
