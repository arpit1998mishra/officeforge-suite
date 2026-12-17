/**
 * OfficeForge Suite - batch Excel utilities page
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Combine, FileDiff, FolderOpen, LoaderCircle, Scissors, X } from 'lucide-react';
import type ExcelJS from 'exceljs';
import { formatBytes } from '@/lib/format';
import { runtimeBridge, type PickedFile } from '@/services/runtimeBridge';
import { compareSheets, loadWorkbook, mergeWorkbooks, splitWorkbook, zipFiles, type CompareResult, type MergeMode } from './batch';

const FILTER = [{ name: 'Spreadsheets', extensions: ['xlsx', 'csv', 'tsv'] }];
const XLSX = [{ name: 'Excel workbook', extensions: ['xlsx'] }];
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');
const read = async (f: PickedFile) => ({ name: f.name, bytes: await f.bytes() });

function Card({ icon: Icon, title, blurb, children }: { icon: typeof Combine; title: string; blurb: string; children: ReactNode }) {
  return (
    <section className="card p-6">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          <p className="muted text-sm">{blurb}</p>
        </div>
      </div>
      <div className="mt-5 space-y-4 text-sm">{children}</div>
    </section>
  );
}

function Status({ busy, error, done }: { busy: boolean; error: string | null; done: string | null }) {
  return (
    <div aria-live="polite">
      {busy && <p className="flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" /> Working</p>}
      {error && <p className="font-medium text-red-700 dark:text-red-400">{error}</p>}
      {done && <p className="font-medium text-emerald-700 dark:text-emerald-400">{done}</p>}
    </div>
  );
}

function FileList({ files, remove }: { files: PickedFile[]; remove(i: number): void }) {
  if (files.length === 0) return null;
  return (
    <ul className="divide-y divide-ink-200 rounded-lg border border-ink-200 dark:divide-ink-800 dark:border-ink-800">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="muted text-xs">{formatBytes(f.size)}</span>
          <button type="button" className="btn-ghost !p-1" onClick={() => remove(i)} aria-label={`Remove ${f.name}`}><X className="h-4 w-4" /></button>
        </li>
      ))}
    </ul>
  );
}

function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setDone(await fn());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

/* --------------------------------------------------------------------- merge */

function MergeTool() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [mode, setMode] = useState<MergeMode>('sheets');
  const [source, setSource] = useState(true);
  const task = useTask();

  const add = async () => setFiles([...files, ...(await runtimeBridge.openFiles({ multiple: true, filters: FILTER }))]);
  const addFolder = async () => {
    const folder = await runtimeBridge.pickFolder();
    if (folder) setFiles([...files, ...folder.files.filter((f) => /\.(xlsx|csv|tsv)$/i.test(f.name))]);
  };
  const merge = () =>
    task.run(async () => {
      const res = await mergeWorkbooks(await Promise.all(files.map(read)), mode, source);
      const saved = await runtimeBridge.saveFile('Merged.xlsx', res.bytes, XLSX);
      return saved.saved ? `Merged ${files.length} files (${res.sheets} sheets, ${res.rows} rows) into ${saved.location}` : null;
    });

  return (
    <Card icon={Combine} title="Merge workbooks" blurb="Combine several Excel or CSV files into one workbook.">
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={add}>Add files</button>
        {runtimeBridge.info.capabilities.batchFolders && (
          <button className="btn-secondary" onClick={addFolder}><FolderOpen className="h-4 w-4" /> Add a folder</button>
        )}
      </div>
      <FileList files={files} remove={(i) => setFiles(files.filter((_, j) => j !== i))} />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium">How to combine</legend>
        <label className="flex cursor-pointer items-start gap-2">
          <input type="radio" name="merge-mode" className="mt-1 accent-ember-600" checked={mode === 'sheets'} onChange={() => setMode('sheets')} />
          <span>Keep every sheet as its own tab <span className="muted">(formatting kept)</span></span>
        </label>
        <label className="flex cursor-pointer items-start gap-2">
          <input type="radio" name="merge-mode" className="mt-1 accent-ember-600" checked={mode === 'stack'} onChange={() => setMode('stack')} />
          <span>Stack all rows into one sheet <span className="muted">(columns matched by header name)</span></span>
        </label>
        {mode === 'stack' && (
          <label className="ml-6 flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="accent-ember-600" checked={source} onChange={(e) => setSource(e.target.checked)} />
            Add a "Source file" column
          </label>
        )}
      </fieldset>
      <button className="btn-primary" onClick={merge} disabled={task.busy || files.length < 2}>Merge {files.length || ''} files</button>
      <Status {...task} />
    </Card>
  );
}

/* --------------------------------------------------------------------- split */

function SplitTool() {
  const [file, setFile] = useState<PickedFile | null>(null);
  const task = useTask();
  const pick = async () => setFile((await runtimeBridge.openFiles({ filters: XLSX }))[0] ?? file);
  const split = () =>
    task.run(async () => {
      const parts = await splitWorkbook(await read(file!));
      const zipName = `${file!.name.replace(/\.[^.]+$/, '')} - split.zip`;
      const saved = await runtimeBridge.saveFile(zipName, await zipFiles(parts), [{ name: 'ZIP archive', extensions: ['zip'] }]);
      return saved.saved ? `${parts.length} workbooks saved in ${saved.location}` : null;
    });
  return (
    <Card icon={Scissors} title="Split workbook" blurb="Save each sheet of a workbook as its own .xlsx file, bundled in a .zip.">
      <button className="btn-secondary" onClick={pick}>{file ? 'Choose another workbook' : 'Choose a workbook'}</button>
      {file && <FileList files={[file]} remove={() => setFile(null)} />}
      <button className="btn-primary" onClick={split} disabled={task.busy || !file}>Split into separate files</button>
      <Status {...task} />
    </Card>
  );
}

/* ------------------------------------------------------------------- compare */

interface Side {
  file: PickedFile;
  book: ExcelJS.Workbook;
  sheet: string;
}

const KIND_CLASS = { changed: 'bg-amber-200/70 dark:bg-amber-500/25', added: 'bg-emerald-200/70 dark:bg-emerald-500/25', removed: 'bg-red-200/70 dark:bg-red-500/25' } as const;

function CompareTool() {
  const [a, setA] = useState<Side | null>(null);
  const [b, setB] = useState<Side | null>(null);
  const [result, setResult] = useState<CompareResult | null>(null);
  const task = useTask();

  const pick = (set: (s: Side | null) => void) => () =>
    task.run(async () => {
      const [file] = await runtimeBridge.openFiles({ filters: FILTER });
      if (!file) return null;
      const book = await loadWorkbook(await read(file));
      if (book.worksheets.length === 0) throw new Error(`${file.name} has no sheets`);
      set({ file, book, sheet: book.worksheets[0].name });
      setResult(null);
      return null;
    });

  const compare = () =>
    task.run(async () => {
      const res = await compareSheets(a!.book.getWorksheet(a!.sheet)!, b!.book.getWorksheet(b!.sheet)!, a!.file.name, b!.file.name);
      setResult(res);
      return res.diffs.length ? null : 'The two sheets are identical';
    });

  const saveReport = () =>
    task.run(async () => {
      const saved = await runtimeBridge.saveFile('Comparison report.xlsx', result!.report, XLSX);
      return saved.saved ? `Report saved to ${saved.location}` : null;
    });

  const side = (label: string, s: Side | null, set: (s: Side | null) => void) => (
    <div className="rounded-lg border border-ink-200 p-3 dark:border-ink-800">
      <div className="mb-2 text-xs font-medium">{label}</div>
      <button className="btn-secondary w-full" onClick={pick(set)}>{s ? s.file.name : 'Choose a file'}</button>
      {s && s.book.worksheets.length > 1 && (
        <select className="mt-2 w-full rounded-md border border-ink-300 bg-white px-2 py-1.5 dark:border-ink-700 dark:bg-ink-950" value={s.sheet} aria-label={`${label} sheet`} onChange={(e) => { set({ ...s, sheet: e.target.value }); setResult(null); }}>
          {s.book.worksheets.map((w) => <option key={w.id}>{w.name}</option>)}
        </select>
      )}
    </div>
  );

  return (
    <Card icon={FileDiff} title="Compare two sheets" blurb="Find every cell that was changed, added or removed between two versions.">
      <div className="grid gap-3 sm:grid-cols-2">
        {side('Original', a, setA)}
        {side('Revised', b, setB)}
      </div>
      <button className="btn-primary" onClick={compare} disabled={task.busy || !a || !b}>Compare</button>
      <Status {...task} />
      {result && result.diffs.length > 0 && (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-2 py-0.5 ${KIND_CLASS.changed}`}>{result.counts.changed} changed</span>
            <span className={`rounded px-2 py-0.5 ${KIND_CLASS.added}`}>{result.counts.added} added</span>
            <span className={`rounded px-2 py-0.5 ${KIND_CLASS.removed}`}>{result.counts.removed} removed</span>
            <button className="btn-secondary ml-auto !py-1.5" onClick={saveReport}>Save highlighted report (.xlsx)</button>
          </div>
          <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-ink-200 dark:border-ink-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-ink-100 dark:bg-ink-800">
                <tr><th className="px-3 py-2">Cell</th><th className="px-3 py-2">Change</th><th className="px-3 py-2">Before</th><th className="px-3 py-2">After</th></tr>
              </thead>
              <tbody>
                {result.diffs.slice(0, 500).map((d) => (
                  <tr key={d.cell} className="border-t border-ink-200 dark:border-ink-800">
                    <td className="px-3 py-1.5 font-mono">{d.cell}</td>
                    <td className="px-3 py-1.5"><span className={`rounded px-1.5 py-0.5 ${KIND_CLASS[d.kind]}`}>{d.kind}</span></td>
                    <td className="max-w-56 truncate px-3 py-1.5" title={d.before}>{d.before}</td>
                    <td className="max-w-56 truncate px-3 py-1.5" title={d.after}>{d.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.diffs.length > 500 && <p className="muted mt-2 text-xs">Showing the first 500 of {result.diffs.length} differences. The saved report lists all of them.</p>}
        </div>
      )}
    </Card>
  );
}

export default function BatchTools() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-5 py-8">
      <div>
        <Link to="/app/m/spreadsheet" className="muted inline-flex items-center gap-1.5 text-sm hover:text-ink-950 dark:hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Spreadsheet Studio
        </Link>
        <h1 className="mt-2 text-3xl font-bold">Batch Excel utilities</h1>
        <p className="muted mt-1.5">Files are processed on this device and are not uploaded.</p>
      </div>
      <MergeTool />
      <SplitTool />
      <CompareTool />
    </div>
  );
}
