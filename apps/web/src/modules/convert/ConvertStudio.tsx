/**
 * OfficeForge Suite - Converters and OCR
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Cloud, Cpu, FileArchive, FileDiff, FileImage, FileSpreadsheet, FileText, FileType, Images, LoaderCircle, Minimize2,
  Presentation, ScanText, Wrench, X, type LucideIcon,
} from 'lucide-react';
import { errorMessage } from '@/components/Modal';
import { formatBytes } from '@/lib/format';
import type { NamedBytes } from '@/lib/zip';
import { engineCall, engineConfigured, engineHealth, type EngineHealth } from '@/services/engine';
import { runtimeBridge, type PickedFile } from '@/services/runtimeBridge';
import { useAppStore } from '@/store/useAppStore';
import { comparePdfs, imagesToPdf, pagePreview, pdfToHtml, pdfToImages, pdfToText, type PageDiff } from './deviceTools';

type Options = Record<string, string>;

interface Choice {
  key: string;
  label: string;
  choices: [string, string][];
  initial: string;
}

interface Outcome {
  file: NamedBytes;
  info: string;
}

interface ToolDef {
  id: string;
  group: 'To PDF' | 'From PDF' | 'Optimise' | 'OCR';
  title: string;
  description: string;
  icon: LucideIcon;
  accepts: string[];
  multiple?: boolean;
  /** 'device' runs in this app; 'engine' needs the conversion engine. */
  runs: 'device' | 'engine';
  /** Extra program the engine needs for this tool. */
  needs?: 'libreoffice' | 'tesseract';
  options?: Choice[];
  run(files: NamedBytes[], o: Options, progress: (text: string) => void, health: EngineHealth | null): Promise<Outcome[]>;
}

const one = (file: NamedBytes, info = ''): Outcome[] => [{ file, info }];
const BROWSER_IMAGES = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp'];
const extOf = (n: string) => n.slice(n.lastIndexOf('.') + 1).toLowerCase();

/** Send each file to an engine endpoint in turn. */
const eachToEngine = (path: string, fields: (o: Options) => Record<string, string> = () => ({})): ToolDef['run'] => async (files, o, progress) => {
  const out: Outcome[] = [];
  for (let i = 0; i < files.length; i++) {
    progress(files.length > 1 ? `Converting ${i + 1} of ${files.length}: ${files[i].name}` : `Converting ${files[i].name}`);
    const res = await engineCall(path, [files[i]], fields(o));
    out.push({ file: res, info: res.info });
  }
  return out;
};

const TOOLS: ToolDef[] = [
  {
    id: 'images-to-pdf', group: 'To PDF', title: 'Images to PDF', icon: Images, runs: 'device', multiple: true,
    description: 'JPEG, PNG, WebP, SVG and TIFF, one image per page.',
    accepts: [...BROWSER_IMAGES, 'tif', 'tiff'],
    options: [
      { key: 'pageSize', label: 'Page size', initial: 'a4', choices: [['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Fit to image']] },
      { key: 'orientation', label: 'Orientation', initial: 'auto', choices: [['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']] },
      { key: 'margin', label: 'Margin', initial: '24', choices: [['0', 'None'], ['24', 'Small'], ['48', 'Medium'], ['72', 'Large']] },
    ],
    async run(files, o, progress) {
      // Browsers cannot decode TIFF, so those go through the engine.
      if (files.some((f) => /^tiff?$/.test(extOf(f.name)))) {
        progress('Converting TIFF pages');
        const res = await engineCall('/convert/images-to-pdf', files, {}, 'files');
        return one(res, res.info);
      }
      return one(await imagesToPdf(files, { pageSize: o.pageSize as 'a4', orientation: o.orientation as 'auto', margin: Number(o.margin) }), `${files.length} ${files.length === 1 ? 'image' : 'images'}`);
    },
  },
  {
    id: 'office-to-pdf', group: 'To PDF', title: 'Word, Excel, PowerPoint to PDF', icon: FileType, runs: 'engine', needs: 'libreoffice', multiple: true,
    description: 'Also OpenDocument, RTF and CSV, converted with LibreOffice.',
    accepts: ['docx', 'doc', 'odt', 'rtf', 'xlsx', 'xls', 'ods', 'csv', 'pptx', 'ppt', 'odp'],
    run: eachToEngine('/convert/to-pdf'),
  },
  {
    id: 'text-to-pdf', group: 'To PDF', title: 'HTML, Markdown, text to PDF', icon: FileText, runs: 'engine', needs: 'libreoffice', multiple: true,
    description: 'Web pages, Markdown notes and plain text files.',
    accepts: ['html', 'htm', 'md', 'txt'],
    run: eachToEngine('/convert/to-pdf'),
  },
  {
    id: 'pdf-to-word', group: 'From PDF', title: 'PDF to Word', icon: FileText, runs: 'engine', needs: 'libreoffice', multiple: true,
    description: 'An editable .docx. Text keeps its position in text frames.',
    accepts: ['pdf'], run: eachToEngine('/convert/pdf-to-docx'),
  },
  {
    id: 'pdf-to-excel', group: 'From PDF', title: 'PDF tables to Excel', icon: FileSpreadsheet, runs: 'engine', multiple: true,
    description: 'Each table found becomes its own sheet.',
    accepts: ['pdf'], run: eachToEngine('/convert/pdf-to-xlsx'),
  },
  {
    id: 'pdf-to-pptx', group: 'From PDF', title: 'PDF to PowerPoint', icon: Presentation, runs: 'engine', needs: 'libreoffice', multiple: true,
    description: 'One slide per page.',
    accepts: ['pdf'], run: eachToEngine('/convert/pdf-to-pptx'),
  },
  {
    id: 'pdf-to-images', group: 'From PDF', title: 'PDF to images', icon: FileImage, runs: 'device',
    description: 'Every page as a JPEG or PNG; several pages are bundled in a .zip.',
    accepts: ['pdf'],
    options: [
      { key: 'format', label: 'Format', initial: 'jpeg', choices: [['jpeg', 'JPEG'], ['png', 'PNG']] },
      { key: 'dpi', label: 'Resolution', initial: '150', choices: [['96', 'Screen (96 dpi)'], ['150', 'Standard (150 dpi)'], ['300', 'Print (300 dpi)']] },
    ],
    async run(files, o, progress) {
      return one(await pdfToImages(files[0], o.format as 'png', Number(o.dpi), (d, t) => progress(`Rendering page ${d} of ${t}`)));
    },
  },
  {
    id: 'pdf-to-text', group: 'From PDF', title: 'PDF to text or HTML', icon: FileText, runs: 'device',
    description: 'The text layer of the document, page by page.',
    accepts: ['pdf'],
    options: [{ key: 'format', label: 'Format', initial: 'txt', choices: [['txt', 'Plain text'], ['html', 'HTML']] }],
    async run(files, o) {
      return one(o.format === 'html' ? await pdfToHtml(files[0]) : await pdfToText(files[0]));
    },
  },
  {
    id: 'pdf-to-pdfa', group: 'From PDF', title: 'PDF to PDF/A', icon: FileArchive, runs: 'engine', needs: 'libreoffice', multiple: true,
    description: 'PDF/A-2b for long-term archiving.',
    accepts: ['pdf'], run: eachToEngine('/convert/pdf-to-pdfa'),
  },
  {
    id: 'compress', group: 'Optimise', title: 'Compress PDF', icon: Minimize2, runs: 'engine', multiple: true,
    description: 'Shrink images and remove unused data. Shows the size before and after.',
    accepts: ['pdf'],
    options: [{ key: 'level', label: 'Compression', initial: 'recommended', choices: [['low', 'Low (best quality)'], ['recommended', 'Recommended'], ['extreme', 'Extreme (smallest file)']] }],
    async run(files, o, progress) {
      const out: Outcome[] = [];
      for (const f of files) {
        progress(`Compressing ${f.name}`);
        const res = await engineCall('/pdf/compress', [f], { level: o.level });
        const [state, before, after] = res.info.split('|');
        const saved = Number(before) - Number(after);
        out.push({
          file: res,
          info: state === 'compressed' ? `${formatBytes(Number(before))} → ${formatBytes(Number(after))}, ${Math.round((saved / Number(before)) * 100)}% smaller` : `${formatBytes(Number(before))}: already as small as this level allows`,
        });
      }
      return out;
    },
  },
  {
    id: 'repair', group: 'Optimise', title: 'Repair PDF', icon: Wrench, runs: 'engine', multiple: true,
    description: 'Rebuild a damaged file so it opens again.',
    accepts: ['pdf'], run: eachToEngine('/pdf/repair'),
  },
  {
    id: 'ocr', group: 'OCR', title: 'OCR scanned PDF or image', icon: ScanText, runs: 'engine', needs: 'tesseract', multiple: true,
    description: 'Make scans searchable, or extract their text or tables.',
    accepts: ['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp'],
    options: [{ key: 'output', label: 'Result', initial: 'pdf', choices: [['pdf', 'Searchable PDF'], ['txt', 'Plain text'], ['xlsx', 'Excel (tables)']] }],
    run: eachToEngine('/ocr', (o) => ({ output: o.output, lang: o.lang || 'eng' })),
  },
];

const LANGUAGE_NAMES: Record<string, string> = {
  eng: 'English', ara: 'Arabic', hin: 'Hindi', fra: 'French', deu: 'German', spa: 'Spanish', ita: 'Italian', por: 'Portuguese', rus: 'Russian',
  chi_sim: 'Chinese (Simplified)', chi_tra: 'Chinese (Traditional)', jpn: 'Japanese', kor: 'Korean', tur: 'Turkish', nld: 'Dutch', pol: 'Polish',
  heb: 'Hebrew', tha: 'Thai', vie: 'Vietnamese', ind: 'Indonesian', urd: 'Urdu', ben: 'Bengali',
};

const read = async (f: PickedFile): Promise<NamedBytes> => ({ name: f.name, bytes: await f.bytes() });

/* --------------------------------------------------------------- tool runner */

function Runner({ tool, health, initial, back }: { tool: ToolDef; health: EngineHealth | null; initial: PickedFile[]; back(): void }) {
  const [files, setFiles] = useState<PickedFile[]>(initial);
  const [options, setOptions] = useState<Options>(() => Object.fromEntries((tool.options ?? []).map((c) => [c.key, c.initial])));
  const [langs, setLangs] = useState<string[]>(['eng']);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Outcome[]>([]);
  const desktopOnly = tool.runs === 'engine' && !engineConfigured;
  const missing = tool.needs && health && (tool.needs === 'libreoffice' ? !health.libreoffice : !health.tesseract) ? tool.needs : null;
  const blocked = tool.runs === 'engine' && (!health || !!missing);

  const add = async () => {
    const picked = await runtimeBridge.openFiles({ multiple: !!tool.multiple, filters: [{ name: tool.title, extensions: tool.accepts }] });
    if (picked.length) setFiles(tool.multiple ? [...files, ...picked] : picked.slice(0, 1));
  };
  const addFolder = async () => {
    const folder = await runtimeBridge.pickFolder();
    if (folder) setFiles([...files, ...folder.files.filter((f) => tool.accepts.includes(extOf(f.name)))]);
  };

  const run = async () => {
    setBusy('Reading files');
    setError(null);
    setResults([]);
    try {
      const wrong = files.find((f) => !tool.accepts.includes(extOf(f.name)));
      if (wrong) throw new Error(`${wrong.name} is not a file type this tool accepts`);
      const out = await tool.run(await Promise.all(files.map(read)), { ...options, lang: langs.join('+') }, setBusy, health);
      setResults(out);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async (o: Outcome) => {
    const e = extOf(o.file.name);
    await runtimeBridge.saveFile(o.file.name, o.file.bytes, [{ name: e.toUpperCase(), extensions: [e] }]);
  };

  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <button onClick={back} className="muted inline-flex cursor-pointer items-center gap-1.5 text-sm hover:text-ink-950 dark:hover:text-white"><ArrowLeft className="h-4 w-4" /> All tools</button>
      <div className="mt-3 flex items-start gap-4">
        <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-700 dark:text-sky-300"><tool.icon className="h-6 w-6" /></span>
        <div>
          <h1 className="text-2xl font-bold">{tool.title}</h1>
          <p className="muted mt-0.5 text-sm">{tool.description}</p>
        </div>
      </div>

      {desktopOnly ? (
        <div className="card mt-6 p-6 text-sm">
          <p className="text-base font-semibold">This tool is in the desktop app</p>
          <p className="muted mt-1.5">It runs on your own computer, so your files are never uploaded. Download the free desktop app to use it. The spreadsheet, the PDF editor and the tools marked "On this device" work here in the browser.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/download" className="btn-primary">Download the desktop app</Link>
            <Link to="/setup" className="btn-secondary">What else it needs</Link>
          </div>
        </div>
      ) : missing ? (
        <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-semibold">{missing === 'libreoffice' ? 'This tool needs LibreOffice' : 'This tool needs Tesseract OCR'}, which was not found on this computer.</p>
          <p className="mt-1">It is free and takes a few minutes to add.</p>
          <Link to="/app/addons" className="btn-primary mt-3 !py-2">Show me how to install it</Link>
        </div>
      ) : blocked ? <EngineNotice /> : null}

      {!desktopOnly && <section className="card mt-6 space-y-4 p-5 text-sm">
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => void add()}>{files.length && tool.multiple ? 'Add more files' : files.length ? 'Choose another file' : tool.multiple ? 'Choose files' : 'Choose a file'}</button>
          {tool.multiple && runtimeBridge.info.capabilities.batchFolders && <button className="btn-secondary" onClick={() => void addFolder()}>Add a folder</button>}
          <span className="muted self-center text-xs">Accepts {tool.accepts.map((a) => `.${a}`).join(' ')}</span>
        </div>
        {files.length > 0 && (
          <ul className="divide-y divide-ink-200 rounded-lg border border-ink-200 dark:divide-ink-800 dark:border-ink-800">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="muted text-xs">{formatBytes(f.size)}</span>
                <button className="btn-ghost !p-1" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}

        {(tool.options?.length || tool.id === 'ocr') && (
          <div className="grid gap-3 sm:grid-cols-3">
            {tool.options?.map((c) => (
              <label key={c.key} className="block">
                <span className="mb-1 block text-xs font-medium">{c.label}</span>
                <select className="w-full rounded-md border border-ink-300 bg-white px-2 py-1.5 dark:border-ink-700 dark:bg-ink-950" value={options[c.key]} onChange={(e) => setOptions({ ...options, [c.key]: e.target.value })}>
                  {c.choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}
        {tool.id === 'ocr' && health && (
          <fieldset>
            <legend className="mb-1 text-xs font-medium">Languages in the document</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {health.ocrLanguages.map((l) => (
                <label key={l} className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" className="accent-ember-600" checked={langs.includes(l)} onChange={(e) => setLangs(e.target.checked ? [...langs, l] : langs.filter((x) => x !== l))} />
                  {LANGUAGE_NAMES[l] ?? l}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <button className="btn-primary" onClick={() => void run()} disabled={!!busy || files.length === 0 || blocked || (tool.id === 'ocr' && langs.length === 0)}>
          {busy ? <><LoaderCircle className="h-4 w-4 animate-spin" /> {busy}</> : files.length > 1 ? `Convert ${files.length} files` : 'Convert'}
        </button>
        <div aria-live="polite">
          {error && <p className="font-medium text-red-700 dark:text-red-400">{error}</p>}
          {results.length > 0 && (
            <ul className="space-y-2">
              {results.map((r, i) => (
                <li key={`${r.file.name}-${i}`} className="flex flex-wrap items-center gap-3 rounded-lg bg-emerald-500/10 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.file.name}</span>
                    <span className="muted text-xs">{formatBytes(r.file.bytes.length)}{r.info && ` · ${r.info}`}</span>
                  </span>
                  <button className="btn-primary !py-1.5" onClick={() => void save(r)}>Save</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>}
    </div>
  );
}

function EngineNotice() {
  return (
    <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
      <p className="font-semibold">The conversion engine is not reachable.</p>
      <p className="mt-1">
        This tool needs it at <span className="font-mono">{runtimeBridge.info.conversionEndpoint}</span>.{' '}
        {runtimeBridge.isDesktop ? 'Restart OfficeForge to start it again.' : 'Tools marked "On this device" work without it.'}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------- compare PDFs */

function Compare({ back }: { back(): void }) {
  const [a, setA] = useState<NamedBytes | null>(null);
  const [b, setB] = useState<NamedBytes | null>(null);
  const [diffs, setDiffs] = useState<PageDiff[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [previews, setPreviews] = useState<[string | null, string | null]>([null, null]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (set: (f: NamedBytes) => void) => async () => {
    const [file] = await runtimeBridge.openFiles({ filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (file) {
      set(await read(file));
      setDiffs(null);
      setOpen(null);
    }
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await comparePdfs(a!, b!);
      setDiffs(d);
      const first = d.find((x) => x.status !== 'same');
      if (first) await show(first.page);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const show = async (page: number) => {
    setOpen(page);
    setPreviews([null, null]);
    setPreviews(await Promise.all([pagePreview(a!, page), pagePreview(b!, page)]) as [string | null, string | null]);
  };

  const changed = diffs?.filter((d) => d.status !== 'same') ?? [];
  const current = diffs?.find((d) => d.page === open);
  const side = (label: string, f: NamedBytes | null, set: (f: NamedBytes) => void) => (
    <div className="rounded-lg border border-ink-200 p-3 dark:border-ink-800">
      <div className="mb-2 text-xs font-medium">{label}</div>
      <button className="btn-secondary w-full" onClick={() => void pick(set)()}><span className="truncate">{f ? f.name : 'Choose a PDF'}</span></button>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <button onClick={back} className="muted inline-flex cursor-pointer items-center gap-1.5 text-sm hover:text-ink-950 dark:hover:text-white"><ArrowLeft className="h-4 w-4" /> All tools</button>
      <h1 className="mt-3 text-2xl font-bold">Compare two PDFs</h1>
      <p className="muted mt-0.5 text-sm">Finds the text that was added or removed on each page and shows the two versions side by side.</p>
      <section className="card mt-6 space-y-4 p-5 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">{side('Original', a, setA)}{side('Revised', b, setB)}</div>
        <button className="btn-primary" onClick={() => void run()} disabled={busy || !a || !b}>{busy ? 'Comparing…' : 'Compare'}</button>
        {error && <p className="font-medium text-red-700 dark:text-red-400">{error}</p>}
        {diffs && (
          <div aria-live="polite">
            <p className="font-medium">{changed.length === 0 ? `The text of all ${diffs.length} pages is identical.` : `${changed.length} of ${diffs.length} pages differ.`}</p>
            {changed.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {changed.map((d) => (
                  <button key={d.page} onClick={() => void show(d.page)} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${open === d.page ? 'bg-ember-600 text-white' : 'bg-ink-100 dark:bg-ink-800'}`}>
                    Page {d.page}{d.status !== 'changed' && ` (${d.status})`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {current && (
          <div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['Original', 'Revised'] as const).map((label, i) => (
                <div key={label}>
                  <div className="mb-1 text-xs font-medium">{label}, page {current.page}</div>
                  {previews[i] ? <img src={previews[i]!} alt={`${label} page ${current.page}`} className="w-full border border-ink-300" /> : <div className="muted flex h-40 items-center justify-center border border-dashed border-ink-300 text-xs">{(i === 0 ? current.status === 'added' : current.status === 'removed') ? 'No such page' : 'Rendering'}</div>}
                </div>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-medium">Removed ({current.removed.length})</div>
                <ul className="space-y-1">{current.removed.map((l, i) => <li key={i} className="rounded bg-red-200/60 px-2 py-1 text-xs dark:bg-red-500/20">{l}</li>)}</ul>
              </div>
              <div>
                <div className="mb-1 text-xs font-medium">Added ({current.added.length})</div>
                <ul className="space-y-1">{current.added.map((l, i) => <li key={i} className="rounded bg-emerald-200/60 px-2 py-1 text-xs dark:bg-emerald-500/20">{l}</li>)}</ul>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/* ----------------------------------------------------------------------- hub */

export default function ConvertStudio({ only }: { only?: 'OCR' }) {
  const [health, setHealth] = useState<EngineHealth | null | undefined>(undefined);
  const [active, setActive] = useState<string | null>(only ? 'ocr' : null);
  const [params, setParams] = useSearchParams();
  const incoming = useMemo(() => {
    const id = params.get('file');
    const item = id ? useAppStore.getState().inbox.find((f) => f.id === id) : undefined;
    return item ? [item.source] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (params.get('file')) setParams({}, { replace: true });
    const ctrl = new AbortController();
    void engineHealth(ctrl.signal).then(setHealth);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tool = TOOLS.find((t) => t.id === active);
  if (active === 'compare') return <Compare back={() => setActive(null)} />;
  if (tool) return <Runner key={tool.id} tool={tool} health={health ?? null} initial={incoming.filter((f) => tool.accepts.includes(extOf(f.name)))} back={() => setActive(null)} />;

  const groups = ['To PDF', 'From PDF', 'Optimise', 'OCR'] as const;
  const usable = (t: ToolDef) => !incoming.length || t.accepts.includes(extOf(incoming[0].name));
  const card = (id: string, Icon: LucideIcon, title: string, description: string, runs: 'device' | 'engine', dim = false): ReactNode => (
    <button key={id} onClick={() => setActive(id)} className={`card flex cursor-pointer gap-3 p-4 text-left transition-colors hover:border-ember-500 dark:hover:border-ember-500 ${dim ? 'opacity-45' : ''}`}>
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300"><Icon className="h-5 w-5" /></span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="muted mt-0.5 block text-xs">{description}</span>
        <span className="muted mt-1.5 inline-flex items-center gap-1 font-mono text-[10px] tracking-wide uppercase">
          {runs === 'device' ? <><Cpu className="h-3 w-3" /> On this device</> : <><Cloud className="h-3 w-3" /> {runtimeBridge.isDesktop ? 'Local engine' : engineConfigured ? 'Conversion engine' : 'Desktop app'}</>}
        </span>
      </span>
    </button>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-5 py-8">
      <div>
        <h1 className="text-3xl font-bold">Converters and OCR</h1>
        <p className="muted mt-1.5">{incoming.length ? `Choose what to do with ${incoming[0].name}.` : 'Pick a tool, then choose your files.'}</p>
      </div>
      {health === null && engineConfigured && <EngineNotice />}
      {!engineConfigured && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>Tools marked <b>Desktop app</b> run on your own computer. The others work right here in the browser.</span>
          <Link to="/download" className="btn-primary !py-2">Download the desktop app</Link>
        </div>
      )}
      {groups.map((g) => (
        <section key={g}>
          <h2 className="text-lg font-bold">{g}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TOOLS.filter((t) => t.group === g).map((t) => card(t.id, t.icon, t.title, t.description, t.runs, !usable(t)))}
            {g === 'Optimise' && card('compare', FileDiff, 'Compare two PDFs', 'See what text changed between two versions, side by side.', 'device')}
          </div>
        </section>
      ))}
    </div>
  );
}
