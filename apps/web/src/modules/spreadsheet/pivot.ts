/**
 * OfficeForge Suite - pivot table engine
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { serialToDate } from './io';

export type Aggregation = 'sum' | 'count' | 'average' | 'min' | 'max';
export type Grouping = 'none' | 'year' | 'quarter' | 'month' | 'bin';

export interface FieldRef {
  /** Column index in the source data. */
  index: number;
  grouping: Grouping;
  /** Bucket width for number grouping. */
  binSize: number;
}
export interface ValueRef {
  index: number;
  agg: Aggregation;
}
export interface PivotConfig {
  rows: FieldRef[];
  columns: FieldRef[];
  values: ValueRef[];
  /** Source column index -> the display values to keep. Missing means keep everything. */
  filters: Record<number, string[]>;
  grandTotals: boolean;
}
export interface PivotSource {
  headers: string[];
  rows: unknown[][];
  /** True for columns whose cells are formatted as dates. */
  dateColumns: boolean[];
}

export const AGG_LABEL: Record<Aggregation, string> = { sum: 'Sum', count: 'Count', average: 'Average', min: 'Min', max: 'Max' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Key {
  label: string;
  sort: number | string;
}

function keyFor(value: unknown, field: FieldRef, isDate: boolean): Key {
  if (value === null || value === undefined || value === '') return { label: '(blank)', sort: Number.POSITIVE_INFINITY };
  if (isDate && typeof value === 'number') {
    const d = serialToDate(value);
    const y = d.getFullYear();
    switch (field.grouping) {
      case 'year':
        return { label: String(y), sort: y };
      case 'quarter': {
        const q = Math.floor(d.getMonth() / 3) + 1;
        return { label: `${y} Q${q}`, sort: y * 10 + q };
      }
      case 'month':
        return { label: `${MONTHS[d.getMonth()]} ${y}`, sort: y * 100 + d.getMonth() };
      default:
        return { label: `${y}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, sort: value };
    }
  }
  if (field.grouping === 'bin' && typeof value === 'number' && field.binSize > 0) {
    const lo = Math.floor(value / field.binSize) * field.binSize;
    return { label: `${lo} - ${lo + field.binSize}`, sort: lo };
  }
  return { label: String(value), sort: typeof value === 'number' ? value : String(value).toLowerCase() };
}

/** Distinct display values of a column, used to build the filter checklists. */
export function distinctValues(source: PivotSource, index: number): string[] {
  const field: FieldRef = { index, grouping: 'none', binSize: 0 };
  const seen = new Map<string, number | string>();
  for (const row of source.rows) {
    const k = keyFor(row[index], field, source.dateColumns[index]);
    if (!seen.has(k.label)) seen.set(k.label, k.sort);
  }
  return [...seen.entries()].sort((a, b) => compare(a[1], b[1])).map(([label]) => label);
}

function compare(a: number | string, b: number | string): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  return a.localeCompare(b);
}

class Acc {
  sum = 0;
  count = 0;
  numeric = 0;
  min = Number.POSITIVE_INFINITY;
  max = Number.NEGATIVE_INFINITY;
  add(v: unknown) {
    if (v === null || v === undefined || v === '') return;
    this.count++;
    if (typeof v === 'number') {
      this.numeric++;
      this.sum += v;
      if (v < this.min) this.min = v;
      if (v > this.max) this.max = v;
    }
  }
  result(agg: Aggregation): number | string {
    switch (agg) {
      case 'count':
        return this.count;
      case 'sum':
        return this.sum;
      case 'average':
        return this.numeric ? this.sum / this.numeric : '';
      case 'min':
        return this.numeric ? this.min : '';
      case 'max':
        return this.numeric ? this.max : '';
    }
  }
}

const SEP = '\u0001';

/** Compute the pivot and return it as a plain grid ready to write to a sheet. */
export function computePivot(source: PivotSource, config: PivotConfig): (string | number)[][] {
  const { rows: rowFields, columns: colFields, values } = config;
  if (values.length === 0) throw new Error('Add at least one field to Values');

  const filterFields = Object.entries(config.filters).map(([i, allowed]) => ({
    field: { index: Number(i), grouping: 'none', binSize: 0 } as FieldRef,
    allowed: new Set(allowed),
  }));

  const rowKeys = new Map<string, Key[]>();
  const colKeys = new Map<string, Key[]>();
  const cells = new Map<string, Acc[]>();
  const newAccs = () => values.map(() => new Acc());
  const bump = (key: string, record: unknown[]) => {
    let accs = cells.get(key);
    if (!accs) cells.set(key, (accs = newAccs()));
    values.forEach((v, i) => accs![i].add(record[v.index]));
  };

  for (const record of source.rows) {
    if (filterFields.some((f) => !f.allowed.has(keyFor(record[f.field.index], f.field, source.dateColumns[f.field.index]).label))) continue;
    const rk = rowFields.map((f) => keyFor(record[f.index], f, source.dateColumns[f.index]));
    const ck = colFields.map((f) => keyFor(record[f.index], f, source.dateColumns[f.index]));
    const rId = rk.map((k) => k.label).join(SEP);
    const cId = ck.map((k) => k.label).join(SEP);
    rowKeys.set(rId, rk);
    colKeys.set(cId, ck);
    bump(`${rId}|${cId}`, record);
    bump(`${rId}|*`, record);
    bump(`*|${cId}`, record);
    bump('*|*', record);
  }

  const sortKeys = (m: Map<string, Key[]>) =>
    [...m.entries()].sort((a, b) => {
      for (let i = 0; i < a[1].length; i++) {
        const d = compare(a[1][i].sort, b[1][i].sort);
        if (d !== 0) return d;
      }
      return 0;
    });
  const rowList = sortKeys(rowKeys);
  const colList = colFields.length ? sortKeys(colKeys) : [['', []] as [string, Key[]]];

  const valueLabel = (v: ValueRef) => `${AGG_LABEL[v.agg]} of ${source.headers[v.index]}`;
  const rowHeaderCount = Math.max(1, rowFields.length);
  const out: (string | number)[][] = [];

  // Header rows: one per column field, then the value labels when there are several values.
  const showTotalCol = config.grandTotals && colFields.length > 0;
  colFields.forEach((f, level) => {
    const line: (string | number)[] = Array(rowHeaderCount).fill('');
    line[rowHeaderCount - 1] = source.headers[f.index];
    for (const [, keys] of colList) for (let i = 0; i < values.length; i++) line.push(keys[level].label);
    if (showTotalCol) for (let i = 0; i < values.length; i++) line.push(level === 0 ? 'Grand Total' : '');
    out.push(line);
  });
  const header: (string | number)[] = rowFields.length ? rowFields.map((f) => source.headers[f.index]) : [''];
  for (let c = 0; c < colList.length; c++) for (const v of values) header.push(valueLabel(v));
  if (showTotalCol) for (const v of values) header.push(valueLabel(v));
  out.push(header);

  const read = (rId: string, cId: string) => {
    const accs = cells.get(`${rId}|${cId}`);
    return values.map((v, i) => (accs ? accs[i].result(v.agg) : ''));
  };
  const cIdFor = (id: string) => (colFields.length ? id : '');

  const dataRows = rowFields.length ? rowList : [['', []] as [string, Key[]]];
  for (const [rId, keys] of dataRows) {
    const line: (string | number)[] = rowFields.length ? keys.map((k) => k.label) : ['Total'];
    for (const [cId] of colList) line.push(...read(rId, colFields.length ? cIdFor(cId) : '*').map((x) => x));
    if (showTotalCol) line.push(...read(rId, '*'));
    out.push(line);
  }

  if (config.grandTotals && rowFields.length > 0) {
    const line: (string | number)[] = Array(rowHeaderCount).fill('');
    line[0] = 'Grand Total';
    for (const [cId] of colList) line.push(...read('*', colFields.length ? cId : '*'));
    if (showTotalCol) line.push(...read('*', '*'));
    out.push(line);
  }
  return out;
}
