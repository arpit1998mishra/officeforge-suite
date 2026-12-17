/**
 * OfficeForge Suite - module and tool catalogue
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Drives the landing-page tool cards, the workspace sidebar and file routing.
 * `phase` is the build phase in which a module's editor is delivered.
 */
import { ArrowLeftRight, FileText, ScanText, Table2, type LucideIcon } from 'lucide-react';

export type ModuleId = 'spreadsheet' | 'pdf' | 'convert' | 'ocr';

export interface ToolDef {
  id: string;
  title: string;
  description: string;
}

export interface ModuleDef {
  id: ModuleId;
  title: string;
  summary: string;
  icon: LucideIcon;
  /** Tailwind classes for the module's accent chip. */
  accent: string;
  phase: 2 | 3 | 4;
  /** File extensions this module opens. */
  accepts: string[];
  tools: ToolDef[];
}

export const MODULES: ModuleDef[] = [
  {
    id: 'spreadsheet',
    title: 'Spreadsheet Studio',
    summary: 'An Excel 365-style workbook editor with formulas, pivot tables and charts.',
    icon: Table2,
    accent: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    phase: 2,
    accepts: ['xlsx', 'xls', 'csv', 'tsv', 'ods', 'json'],
    tools: [
      { id: 'workbook', title: 'Workbook editor', description: 'Ribbon UI, multi-sheet tabs, formatting and a full formula bar.' },
      { id: 'formulas', title: 'Formula engine', description: 'XLOOKUP, FILTER, LET, SUMIFS, IRR and hundreds more, with named ranges.' },
      { id: 'pivot', title: 'Pivot tables & charts', description: 'Drag-and-drop pivots, floating charts and in-cell sparklines.' },
      { id: 'data', title: 'Data tools', description: 'Conditional formatting, validation, sort and filter, Goal Seek.' },
      { id: 'merge-workbooks', title: 'Merge workbooks', description: 'Combine many workbooks or sheets into one file.' },
      { id: 'split-workbook', title: 'Split workbook', description: 'Save each sheet as its own file.' },
      { id: 'compare-sheets', title: 'Compare sheets', description: 'Highlight every difference between two sheets.' },
    ],
  },
  {
    id: 'pdf',
    title: 'PDF Studio',
    summary: 'Edit, annotate, organize, sign and secure PDF documents on a visual canvas.',
    icon: FileText,
    accent: 'bg-ember-500/12 text-ember-700 dark:text-ember-300',
    phase: 3,
    accepts: ['pdf'],
    tools: [
      { id: 'editor', title: 'Visual editor', description: 'Edit text, add images, highlight, draw and comment.' },
      { id: 'organize', title: 'Organize pages', description: 'Reorder, rotate, insert, delete and extract pages.' },
      { id: 'merge', title: 'Merge PDFs', description: 'Sort files and pages visually, then combine them.' },
      { id: 'split', title: 'Split PDF', description: 'By page ranges, fixed intervals, bookmarks or file size.' },
      { id: 'forms', title: 'Forms', description: 'Fill AcroForms and create new fillable fields.' },
      { id: 'sign', title: 'E-signatures & stamps', description: 'Draw, type or upload a signature and reuse it.' },
      { id: 'redact', title: 'Permanent redaction', description: 'Black out content and strip the bytes underneath.' },
      { id: 'style', title: 'Watermarks & numbering', description: 'Watermarks, page numbers, headers, footers and Bates numbers.' },
      { id: 'protect', title: 'Protect & unlock', description: 'AES-256 passwords with user and owner permissions.' },
    ],
  },
  {
    id: 'convert',
    title: 'Converters',
    summary: 'Convert in both directions between PDF, Office documents, images and text.',
    icon: ArrowLeftRight,
    accent: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
    phase: 4,
    accepts: ['pdf', 'docx', 'xlsx', 'csv', 'pptx', 'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'svg', 'html', 'md', 'txt'],
    tools: [
      { id: 'image-to-pdf', title: 'Images to PDF', description: 'JPEG, PNG, WebP, TIFF and SVG with margin and page-size controls.' },
      { id: 'office-to-pdf', title: 'Office to PDF', description: 'Word, Excel and PowerPoint through headless LibreOffice.' },
      { id: 'text-to-pdf', title: 'HTML / Markdown to PDF', description: 'Web pages, Markdown and plain text.' },
      { id: 'pdf-to-word', title: 'PDF to Word', description: 'Editable .docx that keeps the layout.' },
      { id: 'pdf-to-excel', title: 'PDF tables to Excel', description: 'Each detected table lands on its own sheet.' },
      { id: 'pdf-to-pptx', title: 'PDF to PowerPoint', description: 'One slide per page.' },
      { id: 'pdf-to-image', title: 'PDF to images', description: 'High-resolution JPEG or PNG, single pages or a .zip.' },
      { id: 'pdf-to-pdfa', title: 'PDF to PDF/A', description: 'Archival format for long-term storage.' },
      { id: 'compress', title: 'Compress PDF', description: 'Three levels with before and after sizes.' },
    ],
  },
  {
    id: 'ocr',
    title: 'OCR & Scan',
    summary: 'Turn scans and photos into searchable PDFs, editable text and tables.',
    icon: ScanText,
    accent: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
    phase: 4,
    accepts: ['pdf', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'webp'],
    tools: [
      { id: 'searchable-pdf', title: 'Searchable PDF', description: 'Add a selectable text layer to scanned pages.' },
      { id: 'extract-text', title: 'Extract text', description: 'Multi-language recognition with Tesseract.' },
      { id: 'scan-to-excel', title: 'Scan to Excel', description: 'Pull tables out of scanned documents.' },
    ],
  },
];

export const getModule = (id: string | undefined) => MODULES.find((m) => m.id === id);

/** Modules that can open a file with this extension, best match first. */
export function modulesForExtension(ext: string): ModuleDef[] {
  return MODULES.filter((m) => m.accepts.includes(ext.toLowerCase()));
}

export const ALL_EXTENSIONS = Array.from(new Set(MODULES.flatMap((m) => m.accepts))).sort();
