/**
 * OfficeForge Suite - Excel-style ribbon for the Spreadsheet Studio
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useState, type ReactNode } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, BarChart3, Bold, BookMarked, Calculator, ChevronDown,
  Columns3, CopyMinus, Eraser, FileDown, Filter, Grid3x3, Image, Italic, Link2, ListChecks, ListFilter, Lock,
  MessageSquare, Paintbrush, PaintBucket, Redo2, Regex, Rows3, Search, Sigma, Snowflake, Sparkles, SplitSquareHorizontal,
  StickyNote, Strikethrough, Table2, Target, Type, Underline, Undo2, WrapText, ZoomIn, ZoomOut, AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, Combine, RotateCw, Palette, Plus, Minus, TrendingUp, FunctionSquare,
  type LucideIcon,
} from 'lucide-react';
import { BorderStyleTypes, BorderType } from '@univerjs/presets';
import { ShowAddSheetCommentModalOperation } from '@univerjs/preset-sheets-thread-comment';
import { activeBook, activeRange, activeSheet, engine, run } from './univer';
import { colName } from './io';

export type DialogName = 'pivot' | 'chart' | 'duplicates' | 'textToColumns' | 'goalSeek' | 'regex' | 'pdf' | 'customFormat' | 'sparkline' | 'flash';

interface Props {
  openDialog(name: DialogName): void;
  notify(message: string, kind?: 'info' | 'error'): void;
  exportHtml(scope: 'sheet' | 'workbook'): void;
}

const TABS = ['Home', 'Insert', 'Page Layout', 'Formulas', 'Data', 'Review', 'View'] as const;
type Tab = (typeof TABS)[number];

const FONTS = ['Arial', 'Calibri', 'Cambria', 'Courier New', 'Georgia', 'IBM Plex Sans', 'Tahoma', 'Times New Roman', 'Verdana'];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

const NUMBER_FORMATS: { label: string; pattern: string }[] = [
  { label: 'General', pattern: 'General' },
  { label: 'Number', pattern: '#,##0.00' },
  { label: 'Currency ($)', pattern: '"$"#,##0.00' },
  { label: 'Currency (AED)', pattern: '"AED" #,##0.00' },
  { label: 'Currency (€)', pattern: '"€"#,##0.00' },
  { label: 'Currency (₹)', pattern: '"₹"#,##0.00' },
  { label: 'Accounting', pattern: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)' },
  { label: 'Percentage', pattern: '0.00%' },
  { label: 'Short date', pattern: 'yyyy-mm-dd' },
  { label: 'Long date', pattern: 'dddd, mmmm d, yyyy' },
  { label: 'Time', pattern: 'h:mm:ss AM/PM' },
  { label: 'Date and time', pattern: 'yyyy-mm-dd hh:mm' },
  { label: 'Scientific', pattern: '0.00E+00' },
  { label: 'Fraction', pattern: '# ?/?' },
  { label: 'Text', pattern: '@' },
];

/* ---------------------------------------------------------------- building blocks */

function Btn({ icon: Icon, label, onClick, big = false, title }: { icon: LucideIcon; label?: string; onClick(): void; big?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      aria-label={title ?? label}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-700 hover:bg-ink-200/70 dark:text-ink-200 dark:hover:bg-ink-800 ${
        big ? 'h-[52px] min-w-[58px] flex-col gap-1 px-2 text-[11px] leading-tight' : label ? 'h-7 gap-1.5 px-2 text-xs' : 'h-7 w-7'
      }`}
    >
      <Icon className={big ? 'h-5 w-5' : 'h-4 w-4'} />
      {label && <span className="whitespace-nowrap">{label}</span>}
    </button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col border-r border-ink-200 px-2 last:border-r-0 dark:border-ink-800">
      <div className="flex flex-1 items-center gap-0.5">{children}</div>
      <div className="muted pb-0.5 text-center text-[10px] tracking-wide uppercase">{label}</div>
    </div>
  );
}

const Stack = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-0.5">{children}</div>;
const Row = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-0.5">{children}</div>;

function Menu({ icon: Icon, label, items, big = false }: { icon: LucideIcon; label: string; big?: boolean; items: { label: string; run(): void }[] }) {
  const [open, setOpen] = useState(false);
  // The ribbon scrolls sideways, so the list is positioned against the viewport.
  const [at, setAt] = useState({ left: 0, top: 0 });
  return (
    <div className="shrink-0" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button
        type="button"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt({ left: Math.min(box.left, window.innerWidth - 200), top: box.bottom + 4 });
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        className={`inline-flex cursor-pointer items-center justify-center rounded-md text-ink-700 hover:bg-ink-200/70 dark:text-ink-200 dark:hover:bg-ink-800 ${
          big ? 'h-[52px] min-w-[58px] flex-col gap-1 px-2 text-[11px] leading-tight' : 'h-7 gap-1 px-2 text-xs'
        }`}
      >
        <Icon className={big ? 'h-5 w-5' : 'h-4 w-4'} />
        <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
          {label} <ChevronDown className="h-3 w-3" />
        </span>
      </button>
      {open && (
        <div className="card fixed z-50 min-w-44 py-1 shadow-lg" style={at}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              className="block w-full cursor-pointer px-3 py-1.5 text-left text-xs whitespace-nowrap hover:bg-ink-100 dark:hover:bg-ink-800"
              onClick={() => {
                setOpen(false);
                item.run();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const selectClass = 'h-7 rounded-md border border-ink-300 bg-white px-1.5 text-xs dark:border-ink-700 dark:bg-ink-900';

function ColorBtn({ icon: Icon, label, initial, onPick }: { icon: LucideIcon; label: string; initial: string; onPick(color: string): void }) {
  const [color, setColor] = useState(initial);
  return (
    <label title={label} className="relative inline-flex h-7 w-7 cursor-pointer flex-col items-center justify-center rounded-md hover:bg-ink-200/70 dark:hover:bg-ink-800">
      <Icon className="h-3.5 w-3.5 text-ink-700 dark:text-ink-200" />
      <span className="mt-0.5 h-1 w-4 rounded-sm" style={{ background: color }} />
      <input
        type="color"
        value={color}
        aria-label={label}
        className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(e) => {
          setColor(e.target.value);
          onPick(e.target.value);
        }}
      />
    </label>
  );
}

/* --------------------------------------------------------------------- ribbon */

export function Ribbon({ openDialog, notify, exportHtml }: Props) {
  const [tab, setTab] = useState<Tab>('Home');

  /** Run an action on the selection and surface any error as a toast. */
  const onRange = (fn: (r: NonNullable<ReturnType<typeof activeRange>>) => void) => () => {
    const r = activeRange();
    if (!r) return notify('Select some cells first', 'error');
    try {
      fn(r);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'That action failed', 'error');
    }
  };
  const cmd = (id: string, params?: object) => () => {
    void Promise.resolve(run(id, params)).catch((err: unknown) => notify(err instanceof Error ? err.message : 'That action failed', 'error'));
  };
  const style = () => activeRange()?.getCellStyleData() ?? null;

  const autoFunction = (fn: string) =>
    onRange((r) => {
      const sheet = activeSheet();
      const top = r.getRow();
      const left = r.getColumn();
      const bottom = top + r.getHeight() - 1;
      for (let c = left; c < left + r.getWidth(); c++) {
        sheet.getRange(bottom + 1, c).setValue({ f: `=${fn}(${colName(c)}${top + 1}:${colName(c)}${bottom + 1})` } as never);
      }
    });

  const freeze = (mode: 'row' | 'column' | 'selection' | 'none') => () => {
    const sheet = activeSheet();
    if (mode === 'none') sheet.cancelFreeze();
    else if (mode === 'row') sheet.setFreeze({ xSplit: 0, ySplit: 1, startRow: 1, startColumn: 0 });
    else if (mode === 'column') sheet.setFreeze({ xSplit: 1, ySplit: 0, startRow: 0, startColumn: 1 });
    else {
      const r = activeRange();
      if (!r) return notify('Select the cell below and to the right of where the panes should freeze', 'error');
      sheet.setFreeze({ xSplit: r.getColumn(), ySplit: r.getRow(), startRow: r.getRow(), startColumn: r.getColumn() });
    }
  };

  const zoomBy = (delta: number) => () => {
    const sheet = activeSheet();
    sheet.zoom(Math.min(4, Math.max(0.1, Math.round((sheet.getZoom() + delta) * 10) / 10)));
  };

  const structure = (what: 'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'deleteRows' | 'deleteCols') =>
    onRange((r) => {
      const sheet = activeSheet();
      const row = r.getRow();
      const col = r.getColumn();
      if (what === 'rowAbove') sheet.insertRowsBefore(row, r.getHeight());
      if (what === 'rowBelow') sheet.insertRowsAfter(row + r.getHeight() - 1, r.getHeight());
      if (what === 'colLeft') sheet.insertColumnsBefore(col, r.getWidth());
      if (what === 'colRight') sheet.insertColumnsAfter(col + r.getWidth() - 1, r.getWidth());
      if (what === 'deleteRows') sheet.deleteRows(row, r.getHeight());
      if (what === 'deleteCols') sheet.deleteColumns(col, r.getWidth());
    });

  const border = (type: BorderType, s = BorderStyleTypes.THIN) => onRange((r) => void r.setBorder(type, s, '#000000'));

  const panels: Record<Tab, ReactNode> = {
    Home: (
      <>
        <Group label="History">
          <Btn icon={Undo2} title="Undo (Ctrl+Z)" onClick={() => void activeBook().undo()} />
          <Btn icon={Redo2} title="Redo (Ctrl+Y)" onClick={() => void activeBook().redo()} />
          <Btn icon={Paintbrush} title="Format Painter" onClick={cmd('sheet.command.set-once-format-painter')} />
        </Group>
        <Group label="Font">
          <Stack>
            <Row>
              <select className={`${selectClass} w-32`} aria-label="Font" defaultValue="Arial" onChange={(e) => onRange((r) => void r.setFontFamily(e.target.value))()}>
                {FONTS.map((f) => <option key={f}>{f}</option>)}
              </select>
              <select className={`${selectClass} w-14`} aria-label="Font size" defaultValue={11} onChange={(e) => onRange((r) => void r.setFontSize(Number(e.target.value)))()}>
                {SIZES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Row>
            <Row>
              <Btn icon={Bold} title="Bold (Ctrl+B)" onClick={onRange((r) => void r.setFontWeight(style()?.bl ? 'normal' : 'bold'))} />
              <Btn icon={Italic} title="Italic (Ctrl+I)" onClick={onRange((r) => void r.setFontStyle(style()?.it ? 'normal' : 'italic'))} />
              <Btn icon={Underline} title="Underline (Ctrl+U)" onClick={onRange((r) => void r.setFontLine(style()?.ul?.s ? 'none' : 'underline'))} />
              <Btn icon={Strikethrough} title="Strikethrough" onClick={onRange((r) => void r.setFontLine(style()?.st?.s ? 'none' : 'line-through'))} />
              <ColorBtn icon={Type} label="Font colour" initial="#c62308" onPick={(c) => onRange((r) => void r.setFontColor(c))()} />
              <ColorBtn icon={PaintBucket} label="Fill colour" initial="#ffe6d4" onPick={(c) => onRange((r) => void r.setBackgroundColor(c))()} />
              <Menu
                icon={Grid3x3}
                label="Borders"
                items={[
                  { label: 'All borders', run: border(BorderType.ALL) },
                  { label: 'Outside borders', run: border(BorderType.OUTSIDE) },
                  { label: 'Thick outside border', run: border(BorderType.OUTSIDE, BorderStyleTypes.THICK) },
                  { label: 'Inside borders', run: border(BorderType.INSIDE) },
                  { label: 'Top border', run: border(BorderType.TOP) },
                  { label: 'Bottom border', run: border(BorderType.BOTTOM) },
                  { label: 'Double bottom border', run: border(BorderType.BOTTOM, BorderStyleTypes.DOUBLE) },
                  { label: 'Left border', run: border(BorderType.LEFT) },
                  { label: 'Right border', run: border(BorderType.RIGHT) },
                  { label: 'Dashed outside border', run: border(BorderType.OUTSIDE, BorderStyleTypes.DASHED) },
                  { label: 'No border', run: border(BorderType.NONE, BorderStyleTypes.NONE) },
                ]}
              />
            </Row>
          </Stack>
        </Group>
        <Group label="Alignment">
          <Stack>
            <Row>
              <Btn icon={AlignVerticalJustifyStart} title="Top align" onClick={onRange((r) => void r.setVerticalAlignment('top'))} />
              <Btn icon={AlignVerticalJustifyCenter} title="Middle align" onClick={onRange((r) => void r.setVerticalAlignment('middle'))} />
              <Btn icon={AlignVerticalJustifyEnd} title="Bottom align" onClick={onRange((r) => void r.setVerticalAlignment('bottom'))} />
              <Btn icon={WrapText} label="Wrap" onClick={onRange((r) => void r.setWrap(!r.getWrap()))} />
            </Row>
            <Row>
              <Btn icon={AlignLeft} title="Align left" onClick={onRange((r) => void r.setHorizontalAlignment('left'))} />
              <Btn icon={AlignCenter} title="Centre" onClick={onRange((r) => void r.setHorizontalAlignment('center'))} />
              <Btn icon={AlignRight} title="Align right" onClick={onRange((r) => void r.setHorizontalAlignment('normal'))} />
              <Menu
                icon={Combine}
                label="Merge"
                items={[
                  { label: 'Merge cells', run: onRange((r) => void r.merge()) },
                  { label: 'Merge and centre', run: onRange((r) => void r.merge().setHorizontalAlignment('center')) },
                  { label: 'Merge across', run: onRange((r) => void r.mergeAcross()) },
                  { label: 'Unmerge cells', run: onRange((r) => void r.breakApart()) },
                ]}
              />
              <Menu
                icon={RotateCw}
                label="Rotate"
                items={[0, 45, 90, -45, -90].map((a) => ({ label: a === 0 ? 'Horizontal' : `${a > 0 ? '+' : ''}${a}°`, run: onRange((r) => void r.setTextRotation(a)) }))}
              />
            </Row>
          </Stack>
        </Group>
        <Group label="Number">
          <Stack>
            <select
              className={`${selectClass} w-36`}
              aria-label="Number format"
              defaultValue="General"
              onChange={(e) => {
                const v = e.target.value;
                if (v === '__custom') openDialog('customFormat');
                else onRange((r) => void r.setNumberFormat(v))();
                e.target.value = 'General';
              }}
            >
              {NUMBER_FORMATS.map((f) => <option key={f.label} value={f.pattern}>{f.label}</option>)}
              <option value="__custom">Custom…</option>
            </select>
            <Row>
              <Btn icon={Plus} label=".0" title="Increase decimals" onClick={cmd('sheet.command.numfmt.add.decimal.command')} />
              <Btn icon={Minus} label=".0" title="Decrease decimals" onClick={cmd('sheet.command.numfmt.subtract.decimal.command')} />
            </Row>
          </Stack>
        </Group>
        <Group label="Styles">
          <Btn big icon={Palette} label="Conditional" onClick={cmd('sheet.operation.open.conditional.formatting.panel', { value: 0 })} />
        </Group>
        <Group label="Cells">
          <Menu
            big
            icon={Rows3}
            label="Insert"
            items={[
              { label: 'Rows above', run: structure('rowAbove') },
              { label: 'Rows below', run: structure('rowBelow') },
              { label: 'Columns left', run: structure('colLeft') },
              { label: 'Columns right', run: structure('colRight') },
            ]}
          />
          <Menu
            big
            icon={CopyMinus}
            label="Delete"
            items={[
              { label: 'Delete rows', run: structure('deleteRows') },
              { label: 'Delete columns', run: structure('deleteCols') },
            ]}
          />
        </Group>
        <Group label="Editing">
          <Menu
            big
            icon={Sigma}
            label="AutoSum"
            items={['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map((f) => ({ label: f, run: autoFunction(f) }))}
          />
          <Menu
            big
            icon={Eraser}
            label="Clear"
            items={[
              { label: 'Clear all', run: onRange((r) => void r.clear()) },
              { label: 'Clear contents', run: onRange((r) => void r.clearContent()) },
              { label: 'Clear formats', run: onRange((r) => void r.clearFormat()) },
            ]}
          />
          <Btn big icon={Search} label="Find" onClick={cmd('ui.operation.open-replace-dialog')} />
        </Group>
      </>
    ),
    Insert: (
      <>
        <Group label="Tables">
          <Btn big icon={Table2} label="PivotTable" onClick={() => openDialog('pivot')} />
        </Group>
        <Group label="Charts">
          <Btn big icon={BarChart3} label="Chart" onClick={() => openDialog('chart')} />
          <Btn big icon={TrendingUp} label="Sparkline" onClick={() => openDialog('sparkline')} />
        </Group>
        <Group label="Illustrations">
          <Btn big icon={Image} label="Picture" onClick={cmd('sheet.command.insert-float-image')} />
        </Group>
        <Group label="Links">
          <Btn big icon={Link2} label="Link" onClick={cmd('sheet.operation.insert-hyper-link-toolbar')} />
        </Group>
        <Group label="Comments">
          <Btn big icon={MessageSquare} label="Comment" onClick={cmd(ShowAddSheetCommentModalOperation.id)} />
          <Btn big icon={StickyNote} label="Note" onClick={cmd('sheet.operation.add-note-popup')} />
        </Group>
      </>
    ),
    'Page Layout': (
      <>
        <Group label="Export">
          <Btn big icon={FileDown} label="PDF" onClick={() => openDialog('pdf')} />
          <Menu
            big
            icon={FileDown}
            label="HTML"
            items={[
              { label: 'Active sheet', run: () => exportHtml('sheet') },
              { label: 'Entire workbook', run: () => exportHtml('workbook') },
            ]}
          />
        </Group>
        <Group label="Sheet options">
          <Btn big icon={Grid3x3} label="Gridlines" onClick={cmd('sheet.command.toggle-gridlines')} />
          <label className="inline-flex h-[52px] min-w-[58px] cursor-pointer flex-col items-center justify-center gap-1 rounded-md px-2 text-[11px] hover:bg-ink-200/70 dark:hover:bg-ink-800">
            <Palette className="h-5 w-5" />
            Tab colour
            <input type="color" className="sr-only" aria-label="Sheet tab colour" onChange={(e) => void activeSheet().setTabColor(e.target.value)} />
          </label>
        </Group>
        <Group label="Size">
          <Menu
            big
            icon={Columns3}
            label="Columns"
            items={[60, 88, 120, 180, 260].map((w) => ({ label: `${w} px wide`, run: onRange((r) => void activeSheet().setColumnWidths(r.getColumn(), r.getWidth(), w)) }))}
          />
          <Menu
            big
            icon={Rows3}
            label="Rows"
            items={[
              ...[20, 28, 40, 60].map((h) => ({ label: `${h} px tall`, run: onRange((r) => void activeSheet().setRowHeights(r.getRow(), r.getHeight(), h)) })),
              { label: 'Auto-fit height', run: onRange((r) => void activeSheet().setRowAutoHeight(r.getRow(), r.getHeight())) },
            ]}
          />
        </Group>
      </>
    ),
    Formulas: (
      <>
        <Group label="Function library">
          <Btn big icon={FunctionSquare} label="Insert function" onClick={cmd('formula-ui.operation.more-functions')} />
          <Menu big icon={Sigma} label="AutoSum" items={['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map((f) => ({ label: f, run: autoFunction(f) }))} />
        </Group>
        <Group label="Defined names">
          <Btn big icon={BookMarked} label="Name manager" onClick={cmd('sidebar.operation.defined-name', { value: 'open' })} />
        </Group>
        <Group label="Calculation">
          <Btn big icon={Calculator} label="Calculate now" onClick={() => { engine().api.getFormula().executeCalculation(); notify('Workbook recalculated'); }} />
        </Group>
        <Group label="What-if">
          <Btn big icon={Target} label="Goal Seek" onClick={() => openDialog('goalSeek')} />
        </Group>
      </>
    ),
    Data: (
      <>
        <Group label="Sort and filter">
          <Stack>
            <Btn icon={ArrowDownAZ} label="Sort A to Z" onClick={cmd('sheet.command.sort-range-asc')} />
            <Btn icon={ArrowUpAZ} label="Sort Z to A" onClick={cmd('sheet.command.sort-range-desc')} />
          </Stack>
          <Btn big icon={ListFilter} label="Custom sort" onClick={cmd('sheet.command.sort-range-custom')} />
          <Btn big icon={Filter} label="Filter" onClick={cmd('sheet.command.smart-toggle-filter')} />
        </Group>
        <Group label="Data tools">
          <Btn big icon={SplitSquareHorizontal} label="Text to columns" onClick={() => openDialog('textToColumns')} />
          <Btn big icon={Sparkles} label="Flash Fill" onClick={() => openDialog('flash')} />
          <Btn big icon={CopyMinus} label="Remove duplicates" onClick={() => openDialog('duplicates')} />
          <Btn big icon={ListChecks} label="Validation" onClick={cmd('data-validation.operation.open-validation-panel')} />
        </Group>
        <Group label="Forecast">
          <Btn big icon={Target} label="Goal Seek" onClick={() => openDialog('goalSeek')} />
        </Group>
      </>
    ),
    Review: (
      <>
        <Group label="Find">
          <Btn big icon={Search} label="Find" onClick={cmd('ui.operation.open-find-dialog')} />
          <Btn big icon={Regex} label="Regex replace" onClick={() => openDialog('regex')} />
        </Group>
        <Group label="Comments">
          <Btn big icon={MessageSquare} label="New comment" onClick={cmd(ShowAddSheetCommentModalOperation.id)} />
          <Btn big icon={MessageSquare} label="All comments" onClick={cmd('sheet.operation.toggle-comment-panel')} />
          <Btn big icon={StickyNote} label="Note" onClick={cmd('sheet.operation.add-note-popup')} />
        </Group>
        <Group label="Protect">
          <Btn big icon={Lock} label="Protect range" onClick={cmd('sheet.command.add-range-protection-from-toolbar')} />
        </Group>
      </>
    ),
    View: (
      <>
        <Group label="Freeze panes">
          <Menu
            big
            icon={Snowflake}
            label="Freeze"
            items={[
              { label: 'Freeze top row', run: freeze('row') },
              { label: 'Freeze first column', run: freeze('column') },
              { label: 'Freeze at selection', run: freeze('selection') },
              { label: 'Unfreeze panes', run: freeze('none') },
            ]}
          />
        </Group>
        <Group label="Show">
          <Btn big icon={Grid3x3} label="Gridlines" onClick={cmd('sheet.command.toggle-gridlines')} />
        </Group>
        <Group label="Zoom">
          <Btn big icon={ZoomOut} label="Zoom out" onClick={zoomBy(-0.1)} />
          <Btn big icon={Search} label="100%" onClick={() => void activeSheet().zoom(1)} />
          <Btn big icon={ZoomIn} label="Zoom in" onClick={zoomBy(0.1)} />
        </Group>
      </>
    ),
  };

  return (
    <div className="shrink-0 border-b border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900">
      <div role="tablist" className="flex gap-1 px-2 pt-1">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`cursor-pointer rounded-t-md px-3 py-1.5 text-xs font-medium ${
              tab === t
                ? 'border-b-2 border-ember-600 text-ember-700 dark:text-ember-400'
                : 'text-ink-600 hover:text-ink-950 dark:text-ink-400 dark:hover:text-white'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex h-[74px] items-stretch overflow-x-auto overflow-y-visible py-1">
        {panels[tab]}
      </div>
    </div>
  );
}
