/**
 * OfficeForge Suite - Spreadsheet Studio dialogs
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { GripVertical, X } from 'lucide-react';
import { Check, Field, inputClass, Modal } from '@/components/Modal';
import { CHART_COMPONENT, CHART_TYPES, type ChartSpec, type ChartType } from './ChartFloat';
import { flashFill, goalSeek, regexReplace, removeDuplicates, textToColumns, type RegexOptions } from './datatools';
import { savePdf, type PdfOptions } from './exporters';
import { a1, isDateFormat } from './io';
import { AGG_LABEL, computePivot, distinctValues, type Aggregation, type FieldRef, type Grouping, type PivotConfig, type PivotSource, type ValueRef } from './pivot';
import type { DialogName } from './Ribbon';
import { activeBook, activeRange, activeSheet } from './univer';

type Notify = (message: string, kind?: 'info' | 'error') => void;
interface DialogProps {
  close(): void;
  notify: Notify;
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

/** The selection, or the block of data around the cursor when one cell is selected. */
function selectionOrRegion() {
  const r = activeRange();
  if (!r) return null;
  return r.getWidth() === 1 && r.getHeight() === 1 ? r.getDataRegion() : r;
}
const rangeA1 = (r: NonNullable<ReturnType<typeof activeRange>>) =>
  a1(r.getRow(), r.getColumn(), r.getRow() + r.getHeight() - 1, r.getColumn() + r.getWidth() - 1);

/* ----------------------------------------------------------------- pivot table */

type Zone = 'rows' | 'columns' | 'values' | 'filters';

function PivotDialog({ close, notify }: DialogProps) {
  const source = useMemo<PivotSource | null>(() => {
    const r = selectionOrRegion();
    if (!r || r.getHeight() < 2) return null;
    const grid = r.getValues() as unknown[][];
    const formats = r.getNumberFormats();
    return {
      headers: grid[0].map((h, i) => (h === null || h === '' ? `Column ${i + 1}` : String(h))),
      rows: grid.slice(1),
      dateColumns: grid[0].map((_, c) => isDateFormat(formats[1]?.[c])),
    };
  }, []);

  const [rows, setRows] = useState<FieldRef[]>([]);
  const [columns, setColumns] = useState<FieldRef[]>([]);
  const [vals, setVals] = useState<ValueRef[]>([]);
  const [filters, setFilters] = useState<Record<number, string[]>>({});
  const [grandTotals, setGrandTotals] = useState(true);
  const [over, setOver] = useState<Zone | null>(null);

  if (!source) {
    return (
      <Modal title="Create PivotTable" close={close} footer={<button className="btn-secondary" onClick={close}>Close</button>}>
        Select a table with a header row and at least one row of data, then open this dialog again.
      </Modal>
    );
  }

  const isNumeric = (i: number) => !source.dateColumns[i] && source.rows.some((r) => typeof r[i] === 'number');

  const add = (zone: Zone, index: number) => {
    if (zone === 'rows' && !rows.some((f) => f.index === index)) setRows([...rows, { index, grouping: 'none', binSize: 10 }]);
    if (zone === 'columns' && !columns.some((f) => f.index === index)) setColumns([...columns, { index, grouping: 'none', binSize: 10 }]);
    if (zone === 'values') setVals([...vals, { index, agg: isNumeric(index) ? 'sum' : 'count' }]);
    if (zone === 'filters' && !(index in filters)) setFilters({ ...filters, [index]: distinctValues(source, index) });
  };

  const drop = (zone: Zone) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const index = Number(e.dataTransfer.getData('text/plain'));
    if (Number.isInteger(index)) add(zone, index);
  };

  const groupingSelect = (f: FieldRef, update: (f: FieldRef) => void) => {
    const options: [Grouping, string][] = source.dateColumns[f.index]
      ? [['none', 'By day'], ['month', 'By month'], ['quarter', 'By quarter'], ['year', 'By year']]
      : isNumeric(f.index)
        ? [['none', 'Each value'], ['bin', 'Number ranges']]
        : [];
    if (options.length === 0) return null;
    return (
      <>
        <select className="rounded border border-ink-300 bg-transparent px-1 py-0.5 text-xs dark:border-ink-700" value={f.grouping} aria-label="Grouping" onChange={(e) => update({ ...f, grouping: e.target.value as Grouping })}>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {f.grouping === 'bin' && (
          <input type="number" min={0.0001} step="any" value={f.binSize} aria-label="Range size" className="w-16 rounded border border-ink-300 bg-transparent px-1 py-0.5 text-xs dark:border-ink-700" onChange={(e) => update({ ...f, binSize: Number(e.target.value) || 1 })} />
        )}
      </>
    );
  };

  const chip = (label: string, controls: ReactNode, remove: () => void, key: string) => (
    <div key={key} className="flex flex-wrap items-center gap-1.5 rounded-md bg-ink-100 px-2 py-1 text-xs dark:bg-ink-800">
      <span className="font-medium">{label}</span>
      {controls}
      <button type="button" className="ml-auto cursor-pointer" onClick={remove} aria-label={`Remove ${label}`}><X className="h-3.5 w-3.5" /></button>
    </div>
  );

  const zone = (id: Zone, title: string, hint: string, content: ReactNode) => (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(id); }}
      onDragLeave={() => setOver(null)}
      onDrop={drop(id)}
      className={`min-h-24 rounded-lg border-2 border-dashed p-2 ${over === id ? 'border-ember-500 bg-ember-500/8' : 'border-ink-300 dark:border-ink-700'}`}
    >
      <div className="mb-1.5 text-xs font-semibold">{title}</div>
      <div className="space-y-1.5">{content}</div>
      {!content || (Array.isArray(content) && content.length === 0) ? <div className="muted text-xs">{hint}</div> : null}
    </div>
  );

  const create = () => {
    try {
      const config: PivotConfig = { rows, columns, values: vals, filters, grandTotals };
      const grid = computePivot(source, config);
      const book = activeBook();
      let n = 1;
      while (book.getSheetByName(`Pivot ${n}`)) n++;
      const sheet = book.insertSheet(`Pivot ${n}`);
      const width = Math.max(...grid.map((r) => r.length));
      // Labels are written as explicit text so "Jan 2026" is not re-read as a date.
      const padded = grid.map((r) => [...r, ...Array(width - r.length).fill('')].map((v) => (typeof v === 'string' ? { v, t: 1 } : { v })));
      sheet.getRange(0, 0, padded.length, width).setValues(padded as never);
      const headerRows = columns.length + 1;
      sheet.getRange(0, 0, headerRows, width).setFontWeight('bold').setBackgroundColor('#ffe6d4');
      if (rows.length && grandTotals) sheet.getRange(padded.length - 1, 0, 1, width).setFontWeight('bold');
      sheet.setFreeze({ xSplit: 0, ySplit: headerRows, startRow: headerRows, startColumn: 0 });
      book.setActiveSheet(sheet);
      notify(`Pivot table created on "Pivot ${n}" from ${source.rows.length} rows`);
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };

  return (
    <Modal
      wide
      title="Create PivotTable"
      close={close}
      footer={
        <>
          <button className="btn-secondary" onClick={close}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={vals.length === 0}>Create pivot table</button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div>
          <div className="mb-1.5 text-xs font-semibold">Fields ({source.rows.length} rows)</div>
          <p className="muted mb-2 text-xs">Drag a field into an area, or use the buttons.</p>
          <ul className="space-y-1">
            {source.headers.map((h, i) => (
              <li
                key={i}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))}
                className="flex cursor-grab items-center gap-1 rounded-md border border-ink-200 px-1.5 py-1 text-xs dark:border-ink-700"
              >
                <GripVertical className="muted h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate" title={h}>{h}</span>
                {(['rows', 'columns', 'values', 'filters'] as Zone[]).map((z) => (
                  <button key={z} type="button" title={`Add to ${z}`} aria-label={`Add ${h} to ${z}`} onClick={() => add(z, i)} className="cursor-pointer rounded px-1 font-mono text-[10px] uppercase hover:bg-ink-200 dark:hover:bg-ink-700">
                    {z[0]}
                  </button>
                ))}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid content-start gap-3 sm:grid-cols-2">
          {zone('filters', 'Filters', 'Drop a field to filter the source rows',
            Object.keys(filters).map(Number).map((index) => {
              const all = distinctValues(source, index);
              const allowed = filters[index];
              return chip(
                source.headers[index],
                <details className="w-full">
                  <summary className="cursor-pointer">{allowed.length} of {all.length} selected</summary>
                  <div className="mt-1 max-h-32 overflow-y-auto">
                    {all.map((v) => (
                      <label key={v} className="flex items-center gap-1.5">
                        <input type="checkbox" className="accent-ember-600" checked={allowed.includes(v)} onChange={(e) => setFilters({ ...filters, [index]: e.target.checked ? [...allowed, v] : allowed.filter((x) => x !== v) })} />
                        <span className="truncate">{v}</span>
                      </label>
                    ))}
                  </div>
                </details>,
                () => { const next = { ...filters }; delete next[index]; setFilters(next); },
                `f${index}`,
              );
            }))}
          {zone('columns', 'Columns', 'Drop a field to spread values across columns',
            columns.map((f, i) => chip(source.headers[f.index], groupingSelect(f, (n) => setColumns(columns.map((x, j) => (j === i ? n : x)))), () => setColumns(columns.filter((_, j) => j !== i)), `c${f.index}`)))}
          {zone('rows', 'Rows', 'Drop a field to group rows',
            rows.map((f, i) => chip(source.headers[f.index], groupingSelect(f, (n) => setRows(rows.map((x, j) => (j === i ? n : x)))), () => setRows(rows.filter((_, j) => j !== i)), `r${f.index}`)))}
          {zone('values', 'Values', 'Drop a field to summarise',
            vals.map((v, i) => chip(
              source.headers[v.index],
              <select className="rounded border border-ink-300 bg-transparent px-1 py-0.5 text-xs dark:border-ink-700" value={v.agg} aria-label="Summarise by" onChange={(e) => setVals(vals.map((x, j) => (j === i ? { ...x, agg: e.target.value as Aggregation } : x)))}>
                {(Object.keys(AGG_LABEL) as Aggregation[]).map((a) => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}
              </select>,
              () => setVals(vals.filter((_, j) => j !== i)),
              `v${i}`,
            )))}
          <div className="sm:col-span-2">
            <Check label="Show grand totals" checked={grandTotals} onChange={setGrandTotals} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------------------- chart */

function ChartDialog({ close, notify }: DialogProps) {
  const initial = useMemo(() => {
    const r = selectionOrRegion();
    return r ? rangeA1(r) : 'A1:B5';
  }, []);
  const [range, setRange] = useState(initial);
  const [type, setType] = useState<ChartType>('column');
  const [title, setTitle] = useState('');
  const [trendline, setTrendline] = useState(false);

  const insert = () => {
    try {
      const sheet = activeSheet();
      const src = sheet.getRange(range.trim().toUpperCase());
      if (src.getHeight() < 2 || src.getWidth() < 2) throw new Error('Chart data needs a header row, a label column and at least one value');
      const spec: ChartSpec = { type, title: title.trim(), sheetId: sheet.getSheetId(), range: range.trim().toUpperCase(), trendline };
      const x = 120 + Math.round(Math.random() * 60);
      const y = 80 + Math.round(Math.random() * 60);
      const added = sheet.addFloatDomToPosition({
        componentKey: CHART_COMPONENT,
        allowTransform: true,
        initPosition: { startX: x, endX: x + 520, startY: y, endY: y + 320 },
        data: spec,
      });
      if (!added) throw new Error('The chart could not be placed on this sheet');
      notify('Chart inserted. Drag it to move, drag a corner to resize, press Delete to remove.');
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };

  return (
    <Modal title="Insert chart" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={insert}>Insert chart</button></>}>
      <Field label="Data range (first row = series names, first column = labels)">
        <input className={inputClass} value={range} onChange={(e) => setRange(e.target.value)} />
      </Field>
      <Field label="Chart type">
        <select className={inputClass} value={type} onChange={(e) => setType(e.target.value as ChartType)}>
          {CHART_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Title (optional)">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {!['pie', 'donut', 'waterfall'].includes(type) && <Check label="Add a linear trendline" checked={trendline} onChange={setTrendline} />}
      <p className="muted text-xs">The chart redraws when the source cells change.</p>
    </Modal>
  );
}

/* ------------------------------------------------------------------- sparkline */

function SparklineDialog({ close, notify }: DialogProps) {
  const sel = useMemo(() => activeRange(), []);
  const [source, setSource] = useState(sel ? rangeA1(sel) : 'A1:F1');
  const [target, setTarget] = useState(() => {
    if (!sel) return 'G1';
    return a1(sel.getRow(), sel.getColumn() + sel.getWidth(), sel.getRow(), sel.getColumn() + sel.getWidth()).split(':')[0];
  });
  const insert = () => {
    try {
      activeSheet().getRange(target.trim().toUpperCase()).setValue({ f: `=SPARKLINE(${source.trim().toUpperCase()})` } as never);
      notify(`Sparkline added to ${target.toUpperCase()}`);
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Insert sparkline" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={insert}>Insert</button></>}>
      <Field label="Data range"><input className={inputClass} value={source} onChange={(e) => setSource(e.target.value)} /></Field>
      <Field label="Place sparkline in cell"><input className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
      <p className="muted text-xs">Adds the formula =SPARKLINE(range), which draws a miniature bar trend inside the cell and updates with the data.</p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ data tools */

function DuplicatesDialog({ close, notify }: DialogProps) {
  const range = useMemo(() => selectionOrRegion(), []);
  const first = useMemo(() => (range ? (range.getValues()[0] as unknown[]) : []), [range]);
  const [hasHeader, setHasHeader] = useState(true);
  const [cols, setCols] = useState<number[]>(() => first.map((_, i) => i));
  const apply = () => {
    try {
      if (!range) throw new Error('Select the data first');
      activeSheet().setActiveRange(range);
      if (cols.length === 0) throw new Error('Tick at least one column to compare');
      const { removed, kept } = removeDuplicates(hasHeader, cols);
      notify(removed ? `${removed} duplicate ${removed === 1 ? 'row' : 'rows'} removed, ${kept} unique kept` : 'No duplicate rows found');
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Remove duplicates" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply}>Remove duplicates</button></>}>
      <p className="mb-3">Range: <span className="font-mono">{range ? rangeA1(range) : 'none'}</span></p>
      <Check label="My data has a header row" checked={hasHeader} onChange={setHasHeader} />
      <div className="mt-3 mb-1 text-xs font-medium">Rows are duplicates when these columns match:</div>
      <div className="max-h-48 overflow-y-auto">
        {first.map((h, i) => (
          <Check key={i} label={hasHeader && h !== null && h !== '' ? String(h) : `Column ${i + 1}`} checked={cols.includes(i)} onChange={(v) => setCols(v ? [...cols, i] : cols.filter((c) => c !== i))} />
        ))}
      </div>
    </Modal>
  );
}

function TextToColumnsDialog({ close, notify }: DialogProps) {
  const [delimiter, setDelimiter] = useState(',');
  const [custom, setCustom] = useState('');
  const [mergeRepeats, setMergeRepeats] = useState(false);
  const apply = () => {
    try {
      const d = delimiter === 'custom' ? custom : delimiter;
      if (!d) throw new Error('Enter a delimiter');
      const { rows, columns } = textToColumns(d, mergeRepeats);
      notify(`${rows} rows split into ${columns} columns`);
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Text to columns" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply}>Split</button></>}>
      <p className="mb-3">Splits the selected column at each delimiter. Columns to the right are overwritten.</p>
      <Field label="Delimiter">
        <select className={inputClass} value={delimiter} onChange={(e) => setDelimiter(e.target.value)}>
          <option value=",">Comma</option>
          <option value=";">Semicolon</option>
          <option value={'\t'}>Tab</option>
          <option value=" ">Space</option>
          <option value="|">Pipe |</option>
          <option value="custom">Custom…</option>
        </select>
      </Field>
      {delimiter === 'custom' && <Field label="Custom delimiter"><input className={inputClass} value={custom} onChange={(e) => setCustom(e.target.value)} /></Field>}
      <Check label="Treat consecutive delimiters as one" checked={mergeRepeats} onChange={setMergeRepeats} />
    </Modal>
  );
}

function FlashFillDialog({ close, notify }: DialogProps) {
  const apply = () => {
    try {
      const { filled } = flashFill();
      notify(filled ? `Flash Fill completed ${filled} cells` : 'Flash Fill found a pattern but there was nothing left to fill');
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Flash Fill" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply}>Fill selection</button></>}>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>Type one or two examples of the result you want at the top of an empty column, next to your data.</li>
        <li>Select that column from the first example down to the last row to fill.</li>
        <li>Choose Fill selection.</li>
      </ol>
      <p className="muted mt-3 text-xs">It learns patterns built from the words in the columns to the left: picking a word, changing its case, taking initials, and joining pieces with fixed text. Example: "arpit mishra" → "A. Mishra".</p>
    </Modal>
  );
}

function GoalSeekDialog({ close, notify }: DialogProps) {
  const sel = useMemo(() => activeRange(), []);
  const [target, setTarget] = useState(sel ? rangeA1(sel).split(':')[0] : 'B1');
  const [goal, setGoal] = useState('0');
  const [changing, setChanging] = useState('A1');
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    try {
      const g = Number(goal);
      if (!Number.isFinite(g)) throw new Error('The target value must be a number');
      const res = await goalSeek(target, g, changing);
      if (res.found) notify(`Goal Seek found a solution: ${changing.toUpperCase()} = ${Number(res.value.toPrecision(10))} gives ${Number(res.result.toPrecision(10))}`);
      else notify(`Goal Seek could not reach ${g} after ${res.iterations} tries. ${changing.toUpperCase()} was restored.`, 'error');
      close();
    } catch (err) {
      notify(message(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Goal Seek" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply} disabled={busy}>{busy ? 'Solving…' : 'Solve'}</button></>}>
      <Field label="Set cell (must contain a formula)"><input className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
      <Field label="To value"><input className={inputClass} value={goal} onChange={(e) => setGoal(e.target.value)} inputMode="decimal" /></Field>
      <Field label="By changing cell"><input className={inputClass} value={changing} onChange={(e) => setChanging(e.target.value)} /></Field>
    </Modal>
  );
}

function RegexDialog({ close, notify }: DialogProps) {
  const [o, setO] = useState<RegexOptions>({ pattern: '', replacement: '', regex: true, matchCase: false, wholeCell: false, scope: 'sheet', includeFormulas: false });
  const [found, setFound] = useState<string | null>(null);
  const set = <K extends keyof RegexOptions>(k: K, v: RegexOptions[K]) => { setO({ ...o, [k]: v }); setFound(null); };
  const go = (apply: boolean) => {
    try {
      const { cells, matches } = regexReplace(o, apply);
      if (apply) {
        notify(matches ? `Replaced ${matches} matches in ${cells} cells` : 'Nothing matched');
        if (matches) close();
      } else setFound(matches ? `${matches} matches in ${cells} cells` : 'No matches');
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Find and replace (regex)" close={close} footer={<><button className="btn-secondary" onClick={() => go(false)}>Count matches</button><button className="btn-primary" onClick={() => go(true)}>Replace all</button></>}>
      <Field label="Find"><input className={`${inputClass} font-mono`} value={o.pattern} onChange={(e) => set('pattern', e.target.value)} placeholder={o.regex ? '(\\d{3})-(\\d{4})' : ''} /></Field>
      <Field label={o.regex ? 'Replace with ($1, $2 insert captured groups)' : 'Replace with'}><input className={`${inputClass} font-mono`} value={o.replacement} onChange={(e) => set('replacement', e.target.value)} /></Field>
      <Field label="Search in">
        <select className={inputClass} value={o.scope} onChange={(e) => set('scope', e.target.value as RegexOptions['scope'])}>
          <option value="selection">Selected cells</option>
          <option value="sheet">Active sheet</option>
          <option value="workbook">Entire workbook</option>
        </select>
      </Field>
      <Check label="Use regular expressions" checked={o.regex} onChange={(v) => set('regex', v)} />
      <Check label="Match case" checked={o.matchCase} onChange={(v) => set('matchCase', v)} />
      <Check label="Match entire cell contents" checked={o.wholeCell} onChange={(v) => set('wholeCell', v)} />
      <Check label="Also search inside formulas" checked={o.includeFormulas} onChange={(v) => set('includeFormulas', v)} />
      {found && <p className="mt-2 font-medium" aria-live="polite">{found}</p>}
    </Modal>
  );
}

function CustomFormatDialog({ close, notify }: DialogProps) {
  const [pattern, setPattern] = useState(() => activeRange()?.getNumberFormat() || '#,##0.00');
  const apply = () => {
    try {
      const r = activeRange();
      if (!r) throw new Error('Select some cells first');
      r.setNumberFormat(pattern);
      close();
    } catch (err) {
      notify(message(err), 'error');
    }
  };
  return (
    <Modal title="Custom number format" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply}>Apply</button></>}>
      <Field label="Format code"><input className={`${inputClass} font-mono`} value={pattern} onChange={(e) => setPattern(e.target.value)} /></Field>
      <p className="muted text-xs">Examples: <code>#,##0.00</code> · <code>0.0%</code> · <code>dd/mm/yyyy</code> · <code>[Red]-#,##0;#,##0</code> · <code>"AED" #,##0.00</code></p>
    </Modal>
  );
}

function PdfDialog({ close, notify }: DialogProps) {
  const [o, setO] = useState<PdfOptions>({ scope: 'sheet', orientation: 'landscape', paper: 'a4', fitToWidth: true, gridlines: true });
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    try {
      const res = await savePdf(o);
      if (res.saved) notify(`PDF saved${res.location ? ` to ${res.location}` : ''}`);
      close();
    } catch (err) {
      notify(message(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Export to PDF" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={apply} disabled={busy}>{busy ? 'Exporting…' : 'Export PDF'}</button></>}>
      <Field label="What to export">
        <select className={inputClass} value={o.scope} onChange={(e) => setO({ ...o, scope: e.target.value as PdfOptions['scope'] })}>
          <option value="sheet">Active sheet</option>
          <option value="workbook">Entire workbook</option>
        </select>
      </Field>
      <Field label="Orientation">
        <select className={inputClass} value={o.orientation} onChange={(e) => setO({ ...o, orientation: e.target.value as PdfOptions['orientation'] })}>
          <option value="landscape">Landscape</option>
          <option value="portrait">Portrait</option>
        </select>
      </Field>
      <Field label="Paper size">
        <select className={inputClass} value={o.paper} onChange={(e) => setO({ ...o, paper: e.target.value as PdfOptions['paper'] })}>
          <option value="a4">A4</option>
          <option value="letter">Letter</option>
        </select>
      </Field>
      <Check label="Fit all columns on one page width" checked={o.fitToWidth} onChange={(v) => setO({ ...o, fitToWidth: v })} />
      <Check label="Print gridlines" checked={o.gridlines} onChange={(v) => setO({ ...o, gridlines: v })} />
    </Modal>
  );
}

const DIALOGS: Record<DialogName, (p: DialogProps) => ReactNode> = {
  pivot: PivotDialog,
  chart: ChartDialog,
  sparkline: SparklineDialog,
  duplicates: DuplicatesDialog,
  textToColumns: TextToColumnsDialog,
  flash: FlashFillDialog,
  goalSeek: GoalSeekDialog,
  regex: RegexDialog,
  customFormat: CustomFormatDialog,
  pdf: PdfDialog,
};

export function DialogHost({ name, close, notify }: { name: DialogName | null; close(): void; notify: Notify }) {
  if (!name) return null;
  const Dialog = DIALOGS[name];
  return <Dialog close={close} notify={notify} />;
}
