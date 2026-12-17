/**
 * OfficeForge Suite - Spreadsheet Studio engine setup (Univer)
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { createUniver, LocaleType, mergeLocales, type FUniver, type IWorkbookData, type Univer } from '@univerjs/presets';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import coreEnUS from '@univerjs/preset-sheets-core/locales/en-US';
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing';
import drawingEnUS from '@univerjs/preset-sheets-drawing/locales/en-US';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import filterEnUS from '@univerjs/preset-sheets-filter/locales/en-US';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import sortEnUS from '@univerjs/preset-sheets-sort/locales/en-US';
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import cfEnUS from '@univerjs/preset-sheets-conditional-formatting/locales/en-US';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import dvEnUS from '@univerjs/preset-sheets-data-validation/locales/en-US';
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import findEnUS from '@univerjs/preset-sheets-find-replace/locales/en-US';
import { UniverSheetsHyperLinkPreset } from '@univerjs/preset-sheets-hyper-link';
import linkEnUS from '@univerjs/preset-sheets-hyper-link/locales/en-US';
import { UniverSheetsThreadCommentPreset } from '@univerjs/preset-sheets-thread-comment';
import commentEnUS from '@univerjs/preset-sheets-thread-comment/locales/en-US';
import { UniverSheetsNotePreset } from '@univerjs/preset-sheets-note';
import noteEnUS from '@univerjs/preset-sheets-note/locales/en-US';

import '@univerjs/preset-sheets-core/lib/index.css';
import '@univerjs/preset-sheets-drawing/lib/index.css';
import '@univerjs/preset-sheets-filter/lib/index.css';
import '@univerjs/preset-sheets-sort/lib/index.css';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import '@univerjs/preset-sheets-find-replace/lib/index.css';
import '@univerjs/preset-sheets-hyper-link/lib/index.css';
import '@univerjs/preset-sheets-thread-comment/lib/index.css';
import '@univerjs/preset-sheets-note/lib/index.css';

import { ChartFloat, CHART_COMPONENT } from './ChartFloat';
import { sparkline } from './sparkline';

export interface Engine {
  univer: Univer;
  api: FUniver;
  dispose(): void;
}

let current: Engine | null = null;

/** The live engine. Dialogs and floating charts read the workbook through this. */
export function engine(): Engine {
  if (!current) throw new Error('The spreadsheet engine is not running');
  return current;
}

export function blankWorkbook(name = 'Book1'): Partial<IWorkbookData> {
  return {
    name,
    sheetOrder: ['sheet-1'],
    sheets: { 'sheet-1': { id: 'sheet-1', name: 'Sheet1', rowCount: 1000, columnCount: 26 } },
  };
}

export function startEngine(container: HTMLElement, dark: boolean): Engine {
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.EN_US,
    locales: {
      [LocaleType.EN_US]: mergeLocales(
        coreEnUS, drawingEnUS, filterEnUS, sortEnUS, cfEnUS, dvEnUS, findEnUS, linkEnUS, commentEnUS, noteEnUS,
      ),
    },
    darkMode: dark,
    presets: [
      // The OfficeForge ribbon replaces Univer's toolbar; the formula bar,
      // sheet tabs, status bar and context menus stay.
      UniverSheetsCorePreset({ container, toolbar: false, header: true }),
      UniverSheetsDrawingPreset(),
      UniverSheetsFilterPreset(),
      UniverSheetsSortPreset(),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsFindReplacePreset(),
      UniverSheetsHyperLinkPreset(),
      UniverSheetsThreadCommentPreset(),
      UniverSheetsNotePreset(),
    ],
  });

  univerAPI.registerComponent(CHART_COMPONENT, ChartFloat);

  // =SPARKLINE(A1:F1) draws an in-cell trend using block characters.
  univerAPI.getFormula().registerFunction(
    'SPARKLINE',
    (...args: unknown[]) => sparkline(args),
    'Draws a miniature trend chart inside one cell. Usage: =SPARKLINE(range)',
  );

  current = {
    univer,
    api: univerAPI,
    dispose() {
      if (current?.univer === univer) current = null;
      univer.dispose();
    },
  };
  // Handle for automated tests and debugging in development builds only.
  if (import.meta.env.DEV) (window as unknown as { __officeforge?: Engine }).__officeforge = current;
  return current;
}

/** Replace the open workbook. */
export function loadWorkbook(data: Partial<IWorkbookData>) {
  const { api } = engine();
  const open = api.getActiveWorkbook();
  if (open) api.disposeUnit(open.getId());
  api.createWorkbook(data);
}

/** Run a Univer command by id (opens panels, toggles filters and so on). */
export function run(id: string, params?: object) {
  return engine().api.executeCommand(id, params);
}

export const activeBook = () => engine().api.getActiveWorkbook()!;
export const activeSheet = () => activeBook().getActiveSheet();
export const activeRange = () => activeBook().getActiveRange();
