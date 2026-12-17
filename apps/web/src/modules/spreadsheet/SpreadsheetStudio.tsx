/**
 * OfficeForge Suite - Spreadsheet Studio
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, FilePlus2, FolderOpen, Layers, LoaderCircle, Save, X } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { engineCall, engineConfigured } from '@/services/engine';
import { runtimeBridge } from '@/services/runtimeBridge';
import { resolveTheme, useAppStore } from '@/store/useAppStore';
import { DialogHost } from './Dialogs';
import { saveDelimited, saveHtml, saveJson, saveXlsx } from './exporters';
import { fileToModel, OPEN_EXTENSIONS } from './io';
import { Ribbon, type DialogName } from './Ribbon';
import { activeBook, blankWorkbook, loadWorkbook, startEngine, type Engine } from './univer';

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export default function SpreadsheetStudio() {
  const host = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState('Book1');
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const theme = useAppStore((s) => s.theme);

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 5000);
  }, []);

  const openPicked = useCallback(
    async (fileName: string, bytes: () => Promise<Uint8Array>) => {
      try {
        let data = await bytes();
        let openAs = fileName;
        if (/\.(xls|ods)$/i.test(fileName)) {
          // Legacy formats are converted to .xlsx by the conversion engine first.
          if (!engineConfigured) throw new Error(`${fileName}: old .xls and .ods files open in the desktop app (with LibreOffice). Save the file as .xlsx to open it here.`);
          const converted = await engineCall('/convert/to-xlsx', [{ name: fileName, bytes: data }]);
          data = converted.bytes;
          openAs = converted.name;
        }
        const model = await fileToModel(openAs, data);
        loadWorkbook(model);
        setName(model.name ?? 'Book1');
        notify(`Opened ${fileName}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not open ${fileName}`, 'error');
      }
    },
    [notify],
  );

  // Start the engine once, then load the file the user came in with (if any).
  useEffect(() => {
    if (!host.current) return;
    // Each mount gets its own element, so a disposed engine never shares DOM with a live one.
    const mount = document.createElement('div');
    mount.style.cssText = 'position:absolute;inset:0';
    host.current.appendChild(mount);
    const engine = startEngine(mount, resolveTheme(useAppStore.getState().theme) === 'dark');
    engineRef.current = engine;
    engine.api.createWorkbook(blankWorkbook());
    setReady(true);

    const fileId = params.get('file');
    const item = fileId ? useAppStore.getState().inbox.find((f) => f.id === fileId) : undefined;
    if (item) void openPicked(item.name, () => item.source.bytes());
    if (fileId) setParams({}, { replace: true });

    return () => {
      engineRef.current = null;
      // Univer unmounts its own React roots, which must not happen during a render.
      setTimeout(() => {
        engine.dispose();
        mount.remove();
      }, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.api.toggleDarkMode(resolveTheme(theme) === 'dark');
  }, [theme]);

  const act = (fn: () => Promise<{ saved: boolean; location: string | null }> | void, label: string) => async () => {
    setExportOpen(false);
    try {
      activeBook().setName(name.trim() || 'Book1');
      const res = await fn();
      if (res && res.saved) notify(`${label} saved${res.location ? `: ${res.location}` : ''}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : `${label} failed`, 'error');
    }
  };

  const newBook = () => {
    loadWorkbook(blankWorkbook());
    setName('Book1');
  };

  const open = async () => {
    const [file] = await runtimeBridge.openFiles({ filters: [{ name: 'Spreadsheets', extensions: [...OPEN_EXTENSIONS, 'xls', 'ods'] }] });
    if (file) await openPicked(file.name, () => file.bytes());
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-ink-200 bg-white px-3 py-1.5 dark:border-ink-800 dark:bg-ink-900">
        <button className="btn-ghost !py-1.5" onClick={newBook}><FilePlus2 className="h-4 w-4" /> New</button>
        <button className="btn-ghost !py-1.5" onClick={open}><FolderOpen className="h-4 w-4" /> Open</button>
        <button className="btn-ghost !py-1.5" onClick={act(saveXlsx, 'Workbook')}><Save className="h-4 w-4" /> Save .xlsx</button>
        <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setExportOpen(false)}>
          <button className="btn-ghost !py-1.5" onClick={() => setExportOpen((o) => !o)} aria-expanded={exportOpen}>
            Export <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {exportOpen && (
            <div className="card absolute top-full left-0 z-50 mt-1 min-w-52 py-1 text-sm shadow-lg">
              {(
                [
                  ['Active sheet as .csv', act(() => saveDelimited('csv'), 'CSV')],
                  ['Active sheet as .tsv', act(() => saveDelimited('tsv'), 'TSV')],
                  ['Active sheet as .json', act(saveJson, 'JSON')],
                  ['Active sheet as .html', act(() => saveHtml('sheet'), 'HTML')],
                  ['Workbook as .html', act(() => saveHtml('workbook'), 'HTML')],
                  ['PDF…', () => { setExportOpen(false); setDialog('pdf'); }],
                ] as [string, () => void][]
              ).map(([label, run]) => (
                <button key={label} type="button" className="block w-full cursor-pointer px-3 py-1.5 text-left hover:bg-ink-100 dark:hover:bg-ink-800" onClick={run}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <Link to="/app/m/spreadsheet/batch" className="btn-ghost !py-1.5"><Layers className="h-4 w-4" /> Merge, split, compare</Link>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Workbook name"
          className="ml-auto w-56 rounded-md border border-transparent bg-transparent px-2 py-1 text-right text-sm font-medium hover:border-ink-300 focus:border-ink-300 dark:hover:border-ink-700"
        />
        <span className="muted hidden text-[11px] xl:inline">
          {BRAND.short} by {BRAND.author} · {BRAND.websiteLabel}
        </span>
      </div>

      {ready && <Ribbon openDialog={setDialog} notify={notify} exportHtml={(scope) => void act(() => saveHtml(scope), 'HTML')()} />}

      <div className="relative min-h-0 flex-1">
        <div ref={host} className="absolute inset-0" />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Starting the spreadsheet engine
          </div>
        )}
      </div>

      <DialogHost name={dialog} close={() => setDialog(null)} notify={notify} />

      <div className="pointer-events-none fixed right-4 bottom-12 z-[1200] flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm shadow-lg ${
              t.kind === 'error'
                ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100'
                : 'border-ink-200 bg-white dark:border-ink-700 dark:bg-ink-800'
            }`}
          >
            <span className="flex-1">{t.text}</span>
            <button type="button" className="cursor-pointer" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
