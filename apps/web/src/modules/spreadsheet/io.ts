/**
 * OfficeForge Suite - workbook import and export
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * .xlsx goes through ExcelJS and keeps values, formulas, fonts, fills, borders,
 * alignment, number formats, merges, column widths, row heights, frozen panes,
 * tab colours and hidden sheets. .csv, .tsv and .json are handled directly.
 */
import ExcelJS from 'exceljs';
import type { ICellData, IStyleData, IWorkbookData, IWorksheetData } from '@univerjs/presets';
import { BRAND } from '@/config/brand';

/* ------------------------------------------------------------------ helpers */

const PX_PER_CHAR = 7.5;
const PX_PER_POINT = 96 / 72;

const H_ALIGN: Record<string, number> = { left: 1, center: 2, right: 3, justify: 4, fill: 1, distributed: 4, centerContinuous: 2 };
const H_ALIGN_OUT: string[] = ['', 'left', 'center', 'right', 'justify'];
const V_ALIGN: Record<string, number> = { top: 1, middle: 2, bottom: 3, justify: 2, distributed: 2 };
const V_ALIGN_OUT: string[] = ['', 'top', 'middle', 'bottom'];

const BORDER_IN: Record<string, number> = {
  thin: 1, hair: 2, dotted: 3, dashed: 4, dashDot: 5, dashDotDot: 6, double: 7, medium: 8,
  mediumDashed: 9, mediumDashDot: 10, mediumDashDotDot: 11, slantDashDot: 12, thick: 13,
};
const BORDER_OUT = Object.fromEntries(Object.entries(BORDER_IN).map(([k, v]) => [v, k])) as Record<number, ExcelJS.BorderStyle>;

const argbToRgb = (argb?: string) => (argb && argb.length >= 6 ? `#${argb.slice(-6)}` : undefined);
const rgbToArgb = (rgb?: string | null | void) => {
  if (!rgb) return undefined;
  const m = /^#?([0-9a-f]{6})$/i.exec(rgb.trim());
  if (m) return `FF${m[1].toUpperCase()}`;
  const f = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(rgb);
  return f ? `FF${[f[1], f[2], f[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()}` : undefined;
};

/** JS Date to an Excel serial number (1900 date system). */
export function dateToSerial(d: Date): number {
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 86_400_000;
}
export function serialToDate(n: number): Date {
  const ms = Math.round(n * 86_400_000) + Date.UTC(1899, 11, 30);
  const u = new Date(ms);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds());
}
export const isDateFormat = (pattern?: string | null) =>
  !!pattern && /[ymdhs]/i.test(pattern.replace(/\[[^\]]*\]|"[^"]*"|\\./g, '')) && !/general/i.test(pattern);

export function colName(index: number): string {
  let s = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export const a1 = (r1: number, c1: number, r2: number, c2: number) => `${colName(c1)}${r1 + 1}:${colName(c2)}${r2 + 1}`;

/* ------------------------------------------------------------- xlsx -> model */

function styleFromExcel(cell: ExcelJS.Cell): IStyleData | null {
  const s: Record<string, unknown> = {};
  const { font, fill, alignment, border, numFmt } = cell;
  if (font) {
    if (font.name) s.ff = font.name;
    if (font.size) s.fs = font.size;
    if (font.bold) s.bl = 1;
    if (font.italic) s.it = 1;
    if (font.underline) s.ul = { s: 1 };
    if (font.strike) s.st = { s: 1 };
    const c = argbToRgb(font.color?.argb);
    if (c) s.cl = { rgb: c };
  }
  if (fill && fill.type === 'pattern' && fill.pattern === 'solid') {
    const c = argbToRgb(fill.fgColor?.argb);
    if (c) s.bg = { rgb: c };
  }
  if (alignment) {
    if (alignment.horizontal && H_ALIGN[alignment.horizontal]) s.ht = H_ALIGN[alignment.horizontal];
    if (alignment.vertical && V_ALIGN[alignment.vertical]) s.vt = V_ALIGN[alignment.vertical];
    if (alignment.wrapText) s.tb = 3;
    if (typeof alignment.textRotation === 'number' && alignment.textRotation !== 0) s.tr = { a: -alignment.textRotation };
  }
  if (border) {
    const bd: Record<string, unknown> = {};
    for (const [side, key] of [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']] as const) {
      const b = border[side];
      if (b?.style && BORDER_IN[b.style]) bd[key] = { s: BORDER_IN[b.style], cl: { rgb: argbToRgb(b.color?.argb) ?? '#000000' } };
    }
    if (Object.keys(bd).length) s.bd = bd;
  }
  if (numFmt && numFmt !== 'General') s.n = { pattern: numFmt };
  return Object.keys(s).length ? (s as IStyleData) : null;
}

function valueFromExcel(cell: ExcelJS.Cell): ICellData | null {
  const out: ICellData = {};
  let v: unknown = cell.value;
  if (cell.formula) {
    out.f = `=${cell.formula}`;
    v = cell.result;
  }
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { richText?: { text: string }[]; text?: unknown; error?: string; result?: unknown };
    if (o.richText) v = o.richText.map((p) => p.text).join('');
    else if (o.error) v = o.error;
    else if (o.text !== undefined) v = typeof o.text === 'object' ? String((o.text as { richText?: { text: string }[] }).richText?.map((p) => p.text).join('') ?? '') : o.text;
    else if (o.result !== undefined) v = o.result;
    else v = null;
  }
  if (v instanceof Date) {
    out.v = dateToSerial(v);
    out.t = 2;
  } else if (typeof v === 'number') {
    out.v = v;
    out.t = 2;
  } else if (typeof v === 'boolean') {
    out.v = v ? 1 : 0;
    out.t = 3;
  } else if (v !== null && v !== undefined && v !== '') {
    out.v = String(v);
    out.t = 1;
  }
  return out.v === undefined && !out.f ? null : out;
}

export function excelToModel(wb: ExcelJS.Workbook, name: string): Partial<IWorkbookData> {
  const styles: Record<string, IStyleData> = {};
  const styleIds = new Map<string, string>();
  const sheets: Record<string, Partial<IWorksheetData>> = {};
  const sheetOrder: string[] = [];

  wb.eachSheet((ws, n) => {
    const id = `sheet-${n}`;
    const cellData: Record<number, Record<number, ICellData>> = {};
    const rowData: Record<number, { h: number }> = {};
    const columnData: Record<number, { w: number; hd?: 0 | 1 }> = {};
    let maxRow = 0;
    let maxCol = 0;

    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (row.height) rowData[r - 1] = { h: Math.round(row.height * PX_PER_POINT) };
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        // Only the top-left cell of a merge carries data.
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const data = valueFromExcel(cell) ?? {};
        const style = styleFromExcel(cell);
        if (style) {
          const key = JSON.stringify(style);
          let sid = styleIds.get(key);
          if (!sid) {
            sid = `s${styleIds.size + 1}`;
            styleIds.set(key, sid);
            styles[sid] = style;
          }
          data.s = sid;
        }
        if (data.v === undefined && !data.f && !data.s) return;
        (cellData[r - 1] ??= {})[c - 1] = data;
        maxRow = Math.max(maxRow, r);
        maxCol = Math.max(maxCol, c);
      });
    });

    ws.columns?.forEach((col, i) => {
      if (col.width || col.hidden) columnData[i] = { w: Math.round((col.width ?? 9) * PX_PER_CHAR + 5), hd: col.hidden ? 1 : 0 };
    });

    const merges = ((ws.model as unknown as { merges?: string[] }).merges ?? []).map((ref) => {
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ''))!;
      const col = (s: string) => s.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      return { startRow: +m[2] - 1, startColumn: col(m[1]), endRow: +m[4] - 1, endColumn: col(m[3]) };
    });

    const view = ws.views?.[0];
    const frozen = view && view.state === 'frozen' ? { x: view.xSplit ?? 0, y: view.ySplit ?? 0 } : null;

    sheets[id] = {
      id,
      name: ws.name,
      cellData,
      rowData,
      columnData,
      mergeData: merges,
      rowCount: Math.max(1000, maxRow + 100),
      columnCount: Math.max(26, maxCol + 10),
      hidden: ws.state === 'visible' ? 0 : 1,
      tabColor: argbToRgb(ws.properties.tabColor?.argb) ?? '',
      showGridlines: view?.showGridLines === false ? 0 : 1,
      ...(frozen ? { freeze: { xSplit: frozen.x, ySplit: frozen.y, startRow: frozen.y, startColumn: frozen.x } } : {}),
    };
    sheetOrder.push(id);
  });

  if (sheetOrder.length === 0) {
    sheets['sheet-1'] = { id: 'sheet-1', name: 'Sheet1' };
    sheetOrder.push('sheet-1');
  }
  return { name, styles, sheets, sheetOrder };
}

/* ------------------------------------------------------------- model -> xlsx */

function styleToExcel(cell: ExcelJS.Cell, s: IStyleData) {
  const font: Partial<ExcelJS.Font> = {};
  if (s.ff) font.name = s.ff;
  if (s.fs) font.size = s.fs;
  if (s.bl) font.bold = true;
  if (s.it) font.italic = true;
  if (s.ul?.s) font.underline = true;
  if (s.st?.s) font.strike = true;
  const fc = rgbToArgb(s.cl?.rgb);
  if (fc) font.color = { argb: fc };
  if (Object.keys(font).length) cell.font = font;

  const bg = rgbToArgb(s.bg?.rgb);
  if (bg) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };

  const al: Partial<ExcelJS.Alignment> = {};
  if (s.ht && H_ALIGN_OUT[s.ht]) al.horizontal = H_ALIGN_OUT[s.ht] as ExcelJS.Alignment['horizontal'];
  if (s.vt && V_ALIGN_OUT[s.vt]) al.vertical = V_ALIGN_OUT[s.vt] as ExcelJS.Alignment['vertical'];
  if (s.tb === 3) al.wrapText = true;
  if (s.tr?.a) al.textRotation = Math.max(-90, Math.min(90, -s.tr.a));
  if (Object.keys(al).length) cell.alignment = al;

  if (s.bd) {
    const border: Partial<ExcelJS.Borders> = {};
    for (const [key, side] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']] as const) {
      const b = s.bd[key];
      if (b && b.s && BORDER_OUT[b.s]) border[side] = { style: BORDER_OUT[b.s], color: { argb: rgbToArgb(b.cl?.rgb) ?? 'FF000000' } };
    }
    if (Object.keys(border).length) cell.border = border;
  }
  if (s.n?.pattern) cell.numFmt = s.n.pattern;
}

/**
 * Build an ExcelJS workbook from a Univer snapshot.
 * `formulas` supplies the fully expanded formula text per sheet (the snapshot
 * stores shared formulas once), keyed by sheet id.
 */
export function modelToExcel(data: IWorkbookData, formulas: Record<string, string[][]>, only?: string[]): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = `${BRAND.name} - ${BRAND.author} (${BRAND.websiteLabel})`;
  wb.created = new Date();

  for (const id of data.sheetOrder) {
    if (only && !only.includes(id)) continue;
    const sheet = data.sheets[id];
    if (!sheet) continue;
    const ws = wb.addWorksheet(sheet.name ?? id, {
      state: sheet.hidden ? 'hidden' : 'visible',
      properties: sheet.tabColor ? { tabColor: { argb: rgbToArgb(sheet.tabColor) ?? 'FFFFFFFF' } } : {},
    });
    const fgrid = formulas[id] ?? [];

    for (const [rKey, row] of Object.entries((sheet.cellData ?? {}) as Record<string, Record<string, ICellData>>)) {
      const r = Number(rKey);
      for (const [cKey, cellData] of Object.entries(row ?? {})) {
        const c = Number(cKey);
        if (!cellData) continue;
        const cell = ws.getCell(r + 1, c + 1);
        const style = typeof cellData.s === 'string' ? data.styles?.[cellData.s] : cellData.s;
        const formula = fgrid[r]?.[c] || (typeof cellData.f === 'string' ? cellData.f : '');
        let value: ExcelJS.CellValue = null;
        const raw = cellData.v;
        if (raw !== undefined && raw !== null && raw !== '') {
          if (cellData.t === 3) value = raw === 1 || raw === true || raw === 'TRUE';
          else if (cellData.t === 2 || typeof raw === 'number') value = Number(raw);
          else value = String(raw);
        }
        if (formula) {
          cell.value = { formula: formula.replace(/^=/, ''), result: value as number | string | boolean | undefined } as ExcelJS.CellFormulaValue;
        } else if (value !== null) {
          cell.value = value;
        }
        if (style) styleToExcel(cell, style);
      }
    }

    for (const [i, col] of Object.entries(sheet.columnData ?? {})) {
      if (!col) continue;
      const column = ws.getColumn(Number(i) + 1);
      if (col.w) column.width = Math.max(1, (col.w - 5) / PX_PER_CHAR);
      if (col.hd) column.hidden = true;
    }
    for (const [i, row] of Object.entries(sheet.rowData ?? {})) {
      if (!row) continue;
      const r = ws.getRow(Number(i) + 1);
      if (row.h) r.height = row.h / PX_PER_POINT;
      if (row.hd) r.hidden = true;
    }
    for (const m of sheet.mergeData ?? []) ws.mergeCells(m.startRow + 1, m.startColumn + 1, m.endRow + 1, m.endColumn + 1);

    const fx = sheet.freeze?.xSplit ?? 0;
    const fy = sheet.freeze?.ySplit ?? 0;
    ws.views = [
      {
        state: fx > 0 || fy > 0 ? 'frozen' : 'normal',
        xSplit: fx,
        ySplit: fy,
        showGridLines: sheet.showGridlines !== 0,
      } as ExcelJS.WorksheetView,
    ];
  }
  return wb;
}

/* ------------------------------------------------------------ delimited text */

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function toDelimited(rows: unknown[][], delimiter: string): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(delimiter)).join('\r\n');
}

/** Turn typed text into the value Excel would store. */
export function coerce(text: string): string | number | boolean {
  const t = text.trim();
  if (t === '') return '';
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) && !/^-?0\d/.test(t)) return Number(t);
  return text;
}

export function gridToModel(rows: (string | number | boolean | null)[][], name: string, sheetName = 'Sheet1'): Partial<IWorkbookData> {
  const cellData: Record<number, Record<number, ICellData>> = {};
  let maxCol = 0;
  rows.forEach((row, r) => {
    row.forEach((v, c) => {
      if (v === '' || v === null || v === undefined) return;
      (cellData[r] ??= {})[c] = typeof v === 'boolean' ? { v: v ? 1 : 0, t: 3 } : { v, t: typeof v === 'number' ? 2 : 1 };
      maxCol = Math.max(maxCol, c + 1);
    });
  });
  return {
    name,
    sheetOrder: ['sheet-1'],
    sheets: {
      'sheet-1': { id: 'sheet-1', name: sheetName, cellData, rowCount: Math.max(1000, rows.length + 100), columnCount: Math.max(26, maxCol + 10) },
    },
  };
}

/** JSON accepted: an array of objects, an array of arrays, or { sheetName: either }. */
export function jsonToGrid(value: unknown): (string | number | boolean | null)[][] {
  const cell = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : (v as string | number | boolean));
  if (!Array.isArray(value)) {
    if (value && typeof value === 'object') {
      const first = Object.values(value as object).find(Array.isArray);
      if (first) return jsonToGrid(first);
      return Object.entries(value as object).map(([k, v]) => [k, cell(v)]);
    }
    throw new Error('The JSON file must contain an array of rows');
  }
  if (value.every(Array.isArray)) return (value as unknown[][]).map((r) => r.map(cell));
  const keys: string[] = [];
  for (const row of value) if (row && typeof row === 'object') for (const k of Object.keys(row)) if (!keys.includes(k)) keys.push(k);
  return [keys, ...value.map((row) => keys.map((k) => cell((row as Record<string, unknown>)?.[k])))];
}

export function gridToJson(rows: unknown[][]): Record<string, unknown>[] {
  if (rows.length === 0) return [];
  const keys = rows[0].map((h, i) => (h === null || h === undefined || h === '' ? `Column${i + 1}` : String(h)));
  return rows.slice(1).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? null])));
}

/* ------------------------------------------------------------ open any file */

export const OPEN_EXTENSIONS = ['xlsx', 'csv', 'tsv', 'json'];

export async function fileToModel(name: string, bytes: Uint8Array): Promise<Partial<IWorkbookData>> {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const title = name.replace(/\.[^.]+$/, '');
  if (ext === 'xlsx' || ext === 'xlsm') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);
    return excelToModel(wb, title);
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const delimiter = ext === 'tsv' ? '\t' : ext === 'csv' ? ',' : text.includes('\t') ? '\t' : ',';
    return gridToModel(parseDelimited(text, delimiter).map((r) => r.map(coerce)), title, title.slice(0, 31) || 'Sheet1');
  }
  if (ext === 'json') return gridToModel(jsonToGrid(JSON.parse(text)), title);
  if (ext === 'xls' || ext === 'ods') {
    throw new Error(`.${ext} files open through the conversion engine, which is added in Phase 4. Save the file as .xlsx to open it now.`);
  }
  throw new Error(`.${ext} is not a spreadsheet format OfficeForge can open`);
}
