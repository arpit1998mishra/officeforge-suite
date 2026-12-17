/**
 * OfficeForge Suite - save and export the open workbook
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import type { IWorkbookData } from '@univerjs/presets';
import { BRAND } from '@/config/brand';
import { runtimeBridge } from '@/services/runtimeBridge';
import { gridToJson, modelToExcel, toDelimited } from './io';
import { activeBook, activeSheet } from './univer';

type Sheet = ReturnType<typeof activeSheet>;

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Workbook';
const encoder = new TextEncoder();

function trimGrid<T>(grid: T[][]): T[][] {
  const filled = (v: T) => v !== null && v !== undefined && v !== '';
  let lastRow = -1;
  let lastCol = -1;
  grid.forEach((row, r) =>
    row.forEach((v, c) => {
      if (filled(v)) {
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, c);
      }
    }),
  );
  return grid.slice(0, lastRow + 1).map((r) => r.slice(0, lastCol + 1));
}

export const displayGrid = (sheet: Sheet) => trimGrid(sheet.getDataRange().getDisplayValues());
export const rawGrid = (sheet: Sheet) => trimGrid(sheet.getDataRange().getValues() as unknown[][]);

export function snapshot(): { data: IWorkbookData; formulas: Record<string, string[][]> } {
  const book = activeBook();
  const data = book.save();
  const formulas: Record<string, string[][]> = {};
  for (const sheet of book.getSheets()) {
    const range = sheet.getDataRange();
    const grid = range.getFormulas();
    // Re-base to absolute sheet coordinates.
    const top = range.getRow();
    const left = range.getColumn();
    const abs: string[][] = [];
    grid.forEach((row, r) => row.forEach((f, c) => {
      if (f) (abs[top + r] ??= [])[left + c] = f;
    }));
    formulas[sheet.getSheetId()] = abs;
  }
  return { data, formulas };
}

export async function workbookBytes(onlySheetIds?: string[]): Promise<Uint8Array> {
  const { data, formulas } = snapshot();
  const wb = modelToExcel(data, formulas, onlySheetIds);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

export async function saveXlsx() {
  const name = `${safeName(activeBook().getName())}.xlsx`;
  return runtimeBridge.saveFile(name, await workbookBytes(), [{ name: 'Excel workbook', extensions: ['xlsx'] }]);
}

export function saveDelimited(kind: 'csv' | 'tsv') {
  const sheet = activeSheet();
  const text = toDelimited(displayGrid(sheet), kind === 'csv' ? ',' : '\t');
  // The BOM makes Excel read UTF-8 correctly.
  return runtimeBridge.saveFile(`${safeName(sheet.getSheetName())}.${kind}`, encoder.encode(`\uFEFF${text}`), [
    { name: kind.toUpperCase(), extensions: [kind] },
  ]);
}

export function saveJson() {
  const sheet = activeSheet();
  const json = JSON.stringify(gridToJson(rawGrid(sheet)), null, 2);
  return runtimeBridge.saveFile(`${safeName(sheet.getSheetName())}.json`, encoder.encode(json), [{ name: 'JSON', extensions: ['json'] }]);
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function sheetsFor(scope: 'sheet' | 'workbook'): Sheet[] {
  return scope === 'sheet' ? [activeSheet()] : activeBook().getSheets().filter((s) => !s.isSheetHidden());
}

export function saveHtml(scope: 'sheet' | 'workbook') {
  const book = activeBook();
  const sections = sheetsFor(scope)
    .map((sheet) => {
      const grid = displayGrid(sheet);
      const styles = sheet.getDataRange().getCellStyles();
      const top = 0;
      const rows = grid
        .map((row, r) => {
          const cells = row
            .map((v, c) => {
              const st = styles[top + r]?.[c];
              const css: string[] = [];
              if (st?.bold) css.push('font-weight:700');
              if (st?.italic) css.push('font-style:italic');
              if (st?.color?.rgb) css.push(`color:${st.color.rgb}`);
              if (st?.background?.rgb) css.push(`background:${st.background.rgb}`);
              if (/^-?[\d,.]+%?$/.test(v)) css.push('text-align:right');
              return `<td${css.length ? ` style="${css.join(';')}"` : ''}>${escapeHtml(v)}</td>`;
            })
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('\n');
      return `<h2>${escapeHtml(sheet.getSheetName())}</h2>\n<table>\n${rows}\n</table>`;
    })
    .join('\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(book.getName())}</title>
<meta name="generator" content="${BRAND.name} by ${BRAND.author} - ${BRAND.website}">
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#1a1917}h2{font-size:16px;margin:24px 0 8px}
table{border-collapse:collapse;font-size:13px}td{border:1px solid #d9d6cf;padding:4px 8px;white-space:nowrap}</style></head>
<body><h1>${escapeHtml(book.getName())}</h1>
${sections}
</body></html>`;
  return runtimeBridge.saveFile(`${safeName(book.getName())}.html`, encoder.encode(html), [{ name: 'HTML', extensions: ['html'] }]);
}

export interface PdfOptions {
  scope: 'sheet' | 'workbook';
  orientation: 'portrait' | 'landscape';
  paper: 'a4' | 'letter';
  /** Shrink the font until every column fits the page width. */
  fitToWidth: boolean;
  gridlines: boolean;
}

export async function savePdf(o: PdfOptions) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const book = activeBook();
  const doc = new jsPDF({ orientation: o.orientation, unit: 'pt', format: o.paper });
  const margin = 36;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usable = pageWidth - margin * 2;

  const sheets = sheetsFor(o.scope).map((s) => ({ name: s.getSheetName(), grid: displayGrid(s) })).filter((s) => s.grid.length);
  if (sheets.length === 0) throw new Error('There is nothing to export: the sheet is empty');

  sheets.forEach((sheet, index) => {
    if (index > 0) doc.addPage();
    doc.setFontSize(12);
    doc.setTextColor(26, 25, 23);
    doc.text(sheet.name, margin, margin);

    // Natural width of each column at 9pt, then scale the font to fit.
    let fontSize = 9;
    const natural = (size: number) => {
      doc.setFontSize(size);
      const widths = sheet.grid[0].map(() => 0);
      for (const row of sheet.grid) row.forEach((v, c) => (widths[c] = Math.max(widths[c] ?? 0, doc.getTextWidth(v) + 8)));
      return widths;
    };
    let widths = natural(fontSize);
    let total = widths.reduce((a, b) => a + b, 0);
    if (o.fitToWidth && total > usable) {
      fontSize = Math.max(4.5, (fontSize * usable) / total);
      widths = natural(fontSize);
      total = widths.reduce((a, b) => a + b, 0);
    }
    const scale = o.fitToWidth && total > usable ? usable / total : 1;

    autoTable(doc, {
      body: sheet.grid,
      startY: margin + 10,
      margin: { left: margin, right: margin, top: margin, bottom: margin + 6 },
      theme: o.gridlines ? 'grid' : 'plain',
      styles: { fontSize, cellPadding: 3, overflow: 'linebreak', textColor: [26, 25, 23], lineColor: [189, 185, 175], lineWidth: o.gridlines ? 0.4 : 0 },
      columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w * scale }])),
      horizontalPageBreak: !o.fitToWidth,
      tableWidth: 'wrap',
    });
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(111, 106, 96);
    doc.text(`${book.getName()}  ·  Page ${p} of ${pages}`, margin, pageHeight - 18);
    doc.text(`${BRAND.name}  ·  ${BRAND.author}  ·  ${BRAND.websiteLabel}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
  }
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return runtimeBridge.saveFile(`${safeName(book.getName())}.pdf`, bytes, [{ name: 'PDF', extensions: ['pdf'] }]);
}
