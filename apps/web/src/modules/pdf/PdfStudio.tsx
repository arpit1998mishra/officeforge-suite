/**
 * OfficeForge Suite - PDF Studio: visual editor, page organizer, forms, signatures, redaction
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Circle, Copy, Eraser, EyeOff, FilePlus2, FileOutput, FolderOpen, Highlighter,
  Image as ImageIcon, Layers, ListChecks, LoaderCircle, MessageSquare, Minus, MousePointer2, PenLine, Pencil, Plus, Redo2, RotateCcw, RotateCw,
  Ruler, Save, Signature, Square, Stamp, StickyNote, Strikethrough, TextCursorInput, Trash2, Type, Underline, Undo2, Waves, X, ZoomIn, ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { BRAND } from '@/config/brand';
import { errorMessage } from '@/components/Modal';
import { FileDrop } from '@/components/FileDrop';
import { runtimeBridge, type PickedFile } from '@/services/runtimeBridge';
import { useAppStore } from '@/store/useAppStore';
import { AnnotationLayer, type LayerHandle, type Style, type Tool } from './AnnotationLayer';
import {
  blankPage, buildPdf, hasRedaction, loadSource, newPageId, pagesOf, PasswordRequired, readFormFields, renderPage,
  type FormField, type NewField, type PageModel, type Rotation, type Source, type ViewSize,
} from './engine';
import { PasswordDialog, PdfDialogHost, type DocApi, type PdfDialogName } from './PdfDialogs';

const PDF_FILTER = [{ name: 'PDF', extensions: ['pdf'] }];
const FONTS = ['Helvetica', 'Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana'];

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}
interface Snapshot {
  pages: PageModel[];
  current: number;
  label: string;
}

/* ------------------------------------------------------------------ thumbnail */

function Thumb({ page, sources, version }: { page: PageModel; sources: Map<number, Source>; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setVisible(true), { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !ref.current) return;
    let cancelled = false;
    // Render off-screen first so a slow page never leaves a half-drawn thumbnail.
    const off = document.createElement('canvas');
    void renderPage(page, sources, off, 0.22).then(() => {
      if (cancelled || !ref.current) return;
      ref.current.width = off.width;
      ref.current.height = off.height;
      ref.current.getContext('2d')!.drawImage(off, 0, 0);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, page.source, page.index, page.rotation, sources, version]);
  return <canvas ref={ref} className="mx-auto block max-h-40 max-w-full bg-white shadow" width={120} height={160} />;
}

/* -------------------------------------------------------------------- toolbar */

function ToolBtn({ icon: Icon, label, active, onClick, disabled }: { icon: LucideIcon; label: string; active?: boolean; onClick(): void; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'bg-ember-600 text-white' : 'text-ink-700 hover:bg-ink-200/70 dark:text-ink-200 dark:hover:bg-ink-800'
      }`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

const Sep = () => <span className="mx-1 h-6 w-px shrink-0 bg-ink-200 dark:bg-ink-700" />;

function DropMenu({ label, icon: Icon, items }: { label: string; icon: LucideIcon; items: [string, () => void][] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button className="btn-ghost !py-1.5" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon className="h-4 w-4" /> {label} <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="card absolute top-full left-0 z-50 mt-1 min-w-56 py-1 text-sm shadow-lg">
          {items.map(([text, run]) => (
            <button key={text} type="button" className="block w-full cursor-pointer px-3 py-1.5 text-left hover:bg-ink-100 dark:hover:bg-ink-800" onClick={() => { setOpen(false); run(); }}>
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- page */

export default function PdfStudio() {
  const sources = useRef(new Map<number, Source>()).current;
  const [pages, setPages] = useState<PageModel[]>([]);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState('Document.pdf');
  const [zoom, setZoom] = useState(1.1);
  const [tool, setTool] = useState<Tool>('select');
  const [style, setStyle] = useState<Style>({ color: '#c62308', strokeWidth: 2, fontSize: 14, fontFamily: 'Helvetica' });
  const [pendingField, setPendingField] = useState<NewField | null>(null);
  const [dialog, setDialog] = useState<PdfDialogName | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [undoStack, setUndoStack] = useState<Snapshot[]>([]);
  const [redoStack, setRedoStack] = useState<Snapshot[]>([]);
  const [fields, setFields] = useState<Record<number, FormField[]>>({});
  const [formValues, setFormValues] = useState<Record<number, Record<string, string | boolean>>>({});
  const [flatten, setFlatten] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [password, setPassword] = useState<{ file: PickedFile; wrong: boolean; append: boolean } | null>(null);
  const [version, setVersion] = useState(0);
  const [, setViewSize] = useState<ViewSize | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const layer = useRef<LayerHandle>(null);
  const [params, setParams] = useSearchParams();
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 9000 : 5500);
  }, []);

  const task = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setBusy(label);
      try {
        await fn();
      } catch (err) {
        notify(errorMessage(err), 'error');
      } finally {
        setBusy(null);
      }
    },
    [notify],
  );

  /** Record the page list before a structural change so it can be undone. */
  const remember = (label: string) => {
    setUndoStack((s) => [...s.slice(-19), { pages: pagesRef.current, current, label }]);
    setRedoStack([]);
  };
  const change = (label: string, next: PageModel[], nextCurrent = current) => {
    remember(label);
    setPages(next);
    setCurrent(Math.max(0, Math.min(nextCurrent, next.length - 1)));
  };
  const undoDoc = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setRedoStack((s) => [...s, { pages, current, label: last.label }]);
    setUndoStack((s) => s.slice(0, -1));
    setPages(last.pages);
    setCurrent(Math.min(last.current, last.pages.length - 1));
    setVersion((v) => v + 1);
    notify(`Undid: ${last.label}`);
  };
  const redoDoc = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setUndoStack((s) => [...s, { pages, current, label: next.label }]);
    setRedoStack((s) => s.slice(0, -1));
    setPages(next.pages);
    setCurrent(Math.min(next.current, next.pages.length - 1));
    setVersion((v) => v + 1);
  };

  /* ------------------------------------------------------------ opening files */

  const addSource = useCallback(
    async (file: PickedFile, append: boolean, pw?: string) => {
      try {
        const source = await loadSource(file.name, await file.bytes(), pw);
        sources.set(source.id, source);
        const formFields = await readFormFields(source).catch(() => []);
        if (formFields.length) {
          setFields((f) => ({ ...f, [source.id]: formFields }));
          setShowForm(true);
        }
        const added = pagesOf(source);
        if (append && pagesRef.current.length) {
          remember(`add ${file.name}`);
          setPages((p) => [...p, ...added]);
          notify(`${file.name} added (${added.length} pages)`);
        } else {
          setPages(added);
          setCurrent(0);
          setName(file.name);
          setUndoStack([]);
          setRedoStack([]);
          setSelected(new Set());
          notify(`Opened ${file.name} (${added.length} pages)${formFields.length ? `, ${formFields.length} form fields` : ''}`);
        }
        setPassword(null);
      } catch (err) {
        if (err instanceof PasswordRequired) setPassword({ file, wrong: err.wrong, append });
        else notify(errorMessage(err), 'error');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notify, sources],
  );

  const openFiles = (append: boolean) =>
    task('Opening', async () => {
      const files = await runtimeBridge.openFiles({ multiple: true, filters: PDF_FILTER });
      for (let i = 0; i < files.length; i++) await addSource(files[i], append || i > 0);
    });

  // Open the file the user arrived with from the workspace inbox.
  useEffect(() => {
    const id = params.get('file');
    const item = id ? useAppStore.getState().inbox.find((f) => f.id === id) : undefined;
    if (id) setParams({}, { replace: true });
    if (item) void addSource(item.source, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------------------ export */

  const bake = useCallback(async () => {
    const result = await buildPdf(pagesRef.current, sources, { formValues, flattenForms: flatten });
    result.notes.forEach((n) => notify(n));
    return result.bytes;
  }, [sources, formValues, flatten, notify]);

  const replace = useCallback(
    async (bytes: Uint8Array, message: string) => {
      const source = await loadSource(name, bytes);
      sources.set(source.id, source);
      remember(message);
      const formFields = await readFormFields(source).catch(() => []);
      setFields(formFields.length ? { [source.id]: formFields } : {});
      setFormValues({});
      setPages(pagesOf(source));
      setCurrent((c) => Math.min(c, source.pdf.numPages - 1));
      setVersion((v) => v + 1);
      notify(message);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, sources, notify, current],
  );

  const save = () =>
    task('Saving', async () => {
      const redacted = pages.filter((p) => hasRedaction(p.overlay)).length;
      const bytes = await bake();
      const saved = await runtimeBridge.saveFile(name.replace(/\.pdf$/i, '') + (redacted ? ' - redacted' : ' - edited') + '.pdf', bytes, PDF_FILTER);
      if (saved.saved) notify(`Saved ${saved.location}`);
    });

  const extractSelected = () =>
    task('Extracting', async () => {
      const chosen = pages.filter((p) => selected.has(p.id));
      if (chosen.length === 0) throw new Error('Select the pages to extract in the left panel first');
      const { bytes } = await buildPdf(chosen, sources, { formValues, flattenForms: false });
      const saved = await runtimeBridge.saveFile(`${name.replace(/\.pdf$/i, '')} - ${chosen.length} pages.pdf`, bytes, PDF_FILTER);
      if (saved.saved) notify(`${chosen.length} pages saved to ${saved.location}`);
    });

  /* ------------------------------------------------------------ page actions */

  const targets = () => (selected.size ? pages.filter((p) => selected.has(p.id)) : pages[current] ? [pages[current]] : []);
  const rotate = (delta: number, all = false) => {
    const ids = new Set((all ? pages : targets()).map((p) => p.id));
    change(all ? 'rotate all pages' : 'rotate pages', pages.map((p) => (ids.has(p.id) ? { ...p, rotation: ((p.rotation + delta + 360) % 360) as Rotation, overlay: null } : p)));
  };
  const remove = () => {
    const ids = new Set(targets().map((p) => p.id));
    if (ids.size >= pages.length) return notify('A document needs at least one page', 'error');
    change(`delete ${ids.size} ${ids.size === 1 ? 'page' : 'pages'}`, pages.filter((p) => !ids.has(p.id)));
    setSelected(new Set());
  };
  const duplicate = () => {
    const page = pages[current];
    if (!page) return;
    const copy = { ...page, id: newPageId(), overlay: page.overlay ? structuredClone(page.overlay) : null };
    change('duplicate page', [...pages.slice(0, current + 1), copy, ...pages.slice(current + 1)], current + 1);
  };
  const insertBlank = async () => {
    const ref = pages[current];
    let size = { width: 595.28, height: 841.89 };
    if (ref?.source !== null && ref) {
      const p = await sources.get(ref.source!)!.pdf.getPage(ref.index + 1);
      const vp = p.getViewport({ scale: 1 });
      size = { width: vp.width, height: vp.height };
    }
    change('insert blank page', [...pages.slice(0, current + 1), blankPage(size.width, size.height), ...pages.slice(current + 1)], current + 1);
  };
  const insertPdf = () =>
    task('Inserting', async () => {
      const [file] = await runtimeBridge.openFiles({ filters: PDF_FILTER });
      if (!file) return;
      const source = await loadSource(file.name, await file.bytes());
      sources.set(source.id, source);
      const added = pagesOf(source);
      change(`insert ${file.name}`, [...pages.slice(0, current + 1), ...added, ...pages.slice(current + 1)], current + 1);
      notify(`${added.length} pages inserted after page ${current + 1}`);
    });

  const onThumbDrop = (targetId: string) => (e: DragEvent) => {
    e.preventDefault();
    if (!dragId || dragId === targetId) return;
    const moving = selected.has(dragId) ? pages.filter((p) => selected.has(p.id)) : pages.filter((p) => p.id === dragId);
    const ids = new Set(moving.map((p) => p.id));
    if (ids.has(targetId)) return;
    const rest = pages.filter((p) => !ids.has(p.id));
    const at = rest.findIndex((p) => p.id === targetId);
    const from = pages.findIndex((p) => p.id === dragId);
    const to = pages.findIndex((p) => p.id === targetId);
    const insertAt = from < to ? at + 1 : at;
    const next = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
    const currentId = pages[current]?.id;
    change('reorder pages', next, Math.max(0, next.findIndex((p) => p.id === currentId)));
    setDragId(null);
  };

  const clickThumb = (i: number, e: React.MouseEvent) => {
    const id = pages[i].id;
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setSelected(next);
    } else if (e.shiftKey) {
      const [a, b] = [Math.min(current, i), Math.max(current, i)];
      setSelected(new Set(pages.slice(a, b + 1).map((p) => p.id)));
    } else setSelected(new Set());
    setCurrent(i);
  };

  /* ------------------------------------------------------------------ canvas */

  const page = pages[current];
  const updateOverlay = useCallback(
    (overlay: object | null) => {
      const id = pagesRef.current[current]?.id;
      setPages((ps) => ps.map((p) => (p.id === id ? { ...p, overlay } : p)));
    },
    [current],
  );

  const addImage = () =>
    task('Adding image', async () => {
      const [file] = await runtimeBridge.openFiles({ filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }] });
      if (!file) return;
      const bytes = await file.bytes();
      const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
      const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      const url = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(new Blob([bytes as BlobPart], { type: mime }));
      });
      await layer.current?.addImage(url, 280);
      setTool('select');
    });

  const docApi = useMemo<DocApi>(
    () => ({
      name,
      pageCount: pages.length,
      bake,
      replace,
      notify,
      placeImage: (url) => {
        void layer.current?.addImage(url, 180);
        setTool('select');
      },
      placeStamp: (text, color) => {
        layer.current?.addStamp(text, color);
        setTool('select');
      },
      startField: (field) => {
        setPendingField(field);
        setTool('field');
        notify(`Drag on the page to place the "${field.name}" ${field.kind} field`);
      },
    }),
    [name, pages.length, bake, replace, notify],
  );

  const setStyleAnd = (next: Partial<Style>) => {
    setStyle((s) => ({ ...s, ...next }));
    layer.current?.restyle(next);
  };

  const tools: ([Tool, LucideIcon, string] | null)[] = [
    ['select', MousePointer2, 'Select, move and resize'],
    null,
    ['editText', TextCursorInput, 'Edit existing text (click a line of text)'],
    ['text', Type, 'Add text box'],
    ['whiteout', Square, 'Whiteout (cover an area in white)'],
    null,
    ['highlight', Highlighter, 'Highlight'],
    ['underline', Underline, 'Underline'],
    ['strike', Strikethrough, 'Strikethrough'],
    ['squiggly', Waves, 'Squiggly underline'],
    ['note', StickyNote, 'Sticky note'],
    ['callout', MessageSquare, 'Callout box'],
    null,
    ['pen', Pencil, 'Freehand pen'],
    ['eraser', Eraser, 'Eraser (click an annotation to remove it)'],
    ['rect', Square, 'Rectangle'],
    ['ellipse', Circle, 'Ellipse'],
    ['line', Minus, 'Line'],
    ['arrow', ArrowUpRight, 'Arrow'],
    ['measure', Ruler, 'Measure distance'],
    null,
    ['redact', EyeOff, 'Redact (permanently removes what is underneath when saved)'],
  ];

  const formFieldList = Object.entries(fields).flatMap(([sid, list]) => list.map((f) => ({ sid: Number(sid), field: f })));
  const setValue = (sid: number, fieldName: string, value: string | boolean) => setFormValues((v) => ({ ...v, [sid]: { ...v[sid], [fieldName]: value } }));
  const valueOf = (sid: number, f: FormField) => formValues[sid]?.[f.name] ?? f.value;

  const fileBar = (extra: ReactNode) => (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-ink-200 bg-white px-3 py-1.5 dark:border-ink-800 dark:bg-ink-900">
      <button className="btn-ghost !py-1.5" onClick={() => void openFiles(false)}><FolderOpen className="h-4 w-4" /> Open</button>
      {extra}
      <span className="muted ml-auto hidden text-[11px] xl:inline">{BRAND.short} by {BRAND.author} · {BRAND.websiteLabel}</span>
    </div>
  );

  const overlays = (
    <>
      {password && <PasswordDialog fileName={password.file.name} wrong={password.wrong} close={() => setPassword(null)} onSubmit={(pw) => void addSource(password.file, password.append, pw)} />}
      <div className="pointer-events-none fixed right-4 bottom-12 z-[1200] flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm shadow-lg ${t.kind === 'error' ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100' : 'border-ink-200 bg-white dark:border-ink-700 dark:bg-ink-800'}`}>
            <span className="flex-1">{t.text}</span>
            <button type="button" className="cursor-pointer" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </>
  );

  if (!page) {
    return (
      <div className="flex h-full flex-col">
        {fileBar(null)}
        <div className="mx-auto w-full max-w-2xl flex-1 px-5 py-12">
          <h1 className="text-3xl font-bold">PDF Studio</h1>
          <p className="muted mt-1.5 mb-6">Edit, annotate, organize, sign and protect PDF files. Open several to merge them.</p>
          <FileDrop onFiles={(files) => void task('Opening', async () => { const pdfs = files.filter((f) => /\.pdf$/i.test(f.name)); if (!pdfs.length) throw new Error('Choose a PDF file'); for (let i = 0; i < pdfs.length; i++) await addSource(pdfs[i], i > 0); })} />
          {busy && <p className="mt-4 flex items-center gap-2 text-sm"><LoaderCircle className="h-4 w-4 animate-spin" /> {busy}</p>}
        </div>
        {overlays}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {fileBar(
        <>
          <button className="btn-ghost !py-1.5" onClick={() => void openFiles(true)}><Layers className="h-4 w-4" /> Merge PDFs</button>
          <button className="btn-ghost !py-1.5" onClick={() => void save()}><Save className="h-4 w-4" /> Save PDF</button>
          <DropMenu
            label="Document"
            icon={FileOutput}
            items={[
              ['Split PDF…', () => setDialog('split')],
              ['Watermark…', () => setDialog('watermark')],
              ['Page numbers…', () => setDialog('numbers')],
              ['Header and footer…', () => setDialog('headerFooter')],
              ['Bates numbering…', () => setDialog('bates')],
              ['Crop margins…', () => setDialog('crop')],
              ['Metadata…', () => setDialog('metadata')],
              ['Protect with password…', () => setDialog('protect')],
            ]}
          />
          <DropMenu
            label="Forms and sign"
            icon={Signature}
            items={[
              ['Add signature…', () => setDialog('signature')],
              ['Add stamp…', () => setDialog('stamp')],
              ['New form field…', () => setDialog('field')],
              [showForm ? 'Hide form fields panel' : 'Show form fields panel', () => setShowForm((s) => !s)],
              [flatten ? 'Flatten on save: ON (click to turn off)' : 'Flatten form fields on save', () => { setFlatten((f) => !f); notify(flatten ? 'Form fields will stay fillable in the saved PDF' : 'Form fields will be flattened into the page when you save'); }],
            ]}
          />
          <button className="btn-ghost !py-1.5" onClick={undoDoc} disabled={!undoStack.length} title={undoStack.length ? `Undo: ${undoStack[undoStack.length - 1].label}` : 'Nothing to undo'}><Undo2 className="h-4 w-4" /> Undo page change</button>
          <button className="btn-ghost !px-2 !py-1.5" onClick={redoDoc} disabled={!redoStack.length} aria-label="Redo page change"><Redo2 className="h-4 w-4" /></button>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" className="ml-2 w-52 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium hover:border-ink-300 focus:border-ink-300 dark:hover:border-ink-700" />
          {busy && <span className="flex items-center gap-1.5 text-xs"><LoaderCircle className="h-3.5 w-3.5 animate-spin" /> {busy}</span>}
        </>,
      )}

      {/* Annotation toolbar */}
      <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-ink-200 bg-white px-3 py-1 dark:border-ink-800 dark:bg-ink-900">
        {tools.map((t, i) => (t ? <ToolBtn key={t[0]} icon={t[1]} label={t[2]} active={tool === t[0]} onClick={() => setTool(t[0])} /> : <Sep key={i} />))}
        <ToolBtn icon={ImageIcon} label="Insert image" onClick={() => void addImage()} />
        <ToolBtn icon={PenLine} label="Signature" onClick={() => setDialog('signature')} />
        <ToolBtn icon={Stamp} label="Stamp" onClick={() => setDialog('stamp')} />
        <ToolBtn icon={ListChecks} label="New form field" onClick={() => setDialog('field')} />
        <Sep />
        <label className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 px-1 text-xs" title="Colour">
          <input type="color" value={style.color} onChange={(e) => setStyleAnd({ color: e.target.value })} className="h-6 w-7 cursor-pointer" aria-label="Colour" />
        </label>
        <select className="h-7 shrink-0 rounded-md border border-ink-300 bg-white px-1 text-xs dark:border-ink-700 dark:bg-ink-900" value={style.strokeWidth} onChange={(e) => setStyleAnd({ strokeWidth: Number(e.target.value) })} aria-label="Line thickness">
          {[1, 2, 3, 5, 8].map((w) => <option key={w} value={w}>{w} pt</option>)}
        </select>
        <select className="h-7 shrink-0 rounded-md border border-ink-300 bg-white px-1 text-xs dark:border-ink-700 dark:bg-ink-900" value={style.fontFamily} onChange={(e) => setStyleAnd({ fontFamily: e.target.value })} aria-label="Font">
          {FONTS.map((f) => <option key={f}>{f}</option>)}
        </select>
        <select className="h-7 shrink-0 rounded-md border border-ink-300 bg-white px-1 text-xs dark:border-ink-700 dark:bg-ink-900" value={style.fontSize} onChange={(e) => setStyleAnd({ fontSize: Number(e.target.value) })} aria-label="Font size">
          {[8, 9, 10, 11, 12, 14, 16, 18, 24, 32, 48].map((s) => <option key={s}>{s}</option>)}
        </select>
        <Sep />
        <ToolBtn icon={Undo2} label="Undo annotation (this page)" onClick={() => layer.current?.undo()} />
        <ToolBtn icon={Redo2} label="Redo annotation" onClick={() => layer.current?.redo()} />
        <ToolBtn icon={Trash2} label="Delete selected annotation (Delete key)" onClick={() => layer.current?.deleteSelected()} />
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Page navigator */}
        <aside className="flex w-44 shrink-0 flex-col border-r border-ink-200 bg-ink-100 dark:border-ink-800 dark:bg-ink-950">
          <div className="flex flex-wrap justify-center gap-0.5 border-b border-ink-200 p-1 dark:border-ink-800">
            <ToolBtn icon={RotateCcw} label="Rotate left (selected pages)" onClick={() => rotate(-90)} />
            <ToolBtn icon={RotateCw} label="Rotate right (selected pages)" onClick={() => rotate(90)} />
            <ToolBtn icon={Copy} label="Duplicate page" onClick={duplicate} />
            <ToolBtn icon={Trash2} label="Delete selected pages" onClick={remove} />
            <ToolBtn icon={FilePlus2} label="Insert blank page after this one" onClick={() => void insertBlank()} />
            <ToolBtn icon={Plus} label="Insert a PDF after this page" onClick={() => void insertPdf()} />
            <ToolBtn icon={FileOutput} label="Extract selected pages to a new PDF" onClick={() => void extractSelected()} />
            <button type="button" className="cursor-pointer rounded-md px-1.5 text-[11px] hover:bg-ink-200/70 dark:hover:bg-ink-800" onClick={() => rotate(90, true)} title="Rotate every page right">All ↻</button>
          </div>
          <ol className="flex-1 space-y-2 overflow-y-auto p-2">
            {pages.map((p, i) => (
              <li
                key={p.id}
                draggable
                onDragStart={() => setDragId(p.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onThumbDrop(p.id)}
                onClick={(e) => clickThumb(i, e)}
                aria-current={i === current}
                className={`cursor-pointer rounded-md border-2 p-1.5 ${i === current ? 'border-ember-500' : selected.has(p.id) ? 'border-sky-500' : 'border-transparent hover:border-ink-300 dark:hover:border-ink-700'}`}
              >
                <Thumb page={p} sources={sources} version={version} />
                <div className="mt-1 flex items-center justify-center gap-1 text-[11px]">
                  {i + 1}
                  {p.overlay && <span className="h-1.5 w-1.5 rounded-full bg-ember-500" title="Has annotations" />}
                  {hasRedaction(p.overlay) && <EyeOff className="h-3 w-3" aria-label="Has redactions" />}
                </div>
              </li>
            ))}
          </ol>
          <p className="muted border-t border-ink-200 p-2 text-[10px] leading-snug dark:border-ink-800">Drag to reorder. Ctrl or Shift click selects several.</p>
        </aside>

        {/* Page canvas */}
        <section className="flex min-w-0 flex-1 flex-col bg-ink-200 dark:bg-ink-800">
          <div className="flex-1 overflow-auto p-6 text-center">
            <AnnotationLayer
              ref={layer}
              key={page.id}
              page={page}
              sources={sources}
              zoom={zoom}
              tool={tool}
              style={style}
              pendingField={pendingField}
              onChange={updateOverlay}
              onToolDone={() => { setTool('select'); setPendingField(null); }}
              onSize={setViewSize}
            />
          </div>
          <div className="flex shrink-0 items-center justify-center gap-1 border-t border-ink-300 bg-white px-3 py-1 text-xs dark:border-ink-700 dark:bg-ink-900">
            <ToolBtn icon={ChevronLeft} label="Previous page" disabled={current === 0} onClick={() => setCurrent(current - 1)} />
            <span className="w-24 text-center">Page {current + 1} of {pages.length}</span>
            <ToolBtn icon={ChevronRight} label="Next page" disabled={current >= pages.length - 1} onClick={() => setCurrent(current + 1)} />
            <Sep />
            <ToolBtn icon={ZoomOut} label="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.15) * 100) / 100))} />
            <span className="w-12 text-center">{Math.round(zoom * 100)}%</span>
            <ToolBtn icon={ZoomIn} label="Zoom in" onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.15) * 100) / 100))} />
          </div>
        </section>

        {/* Form fields */}
        {showForm && (
          <aside className="w-64 shrink-0 overflow-y-auto border-l border-ink-200 bg-white p-3 text-sm dark:border-ink-800 dark:bg-ink-900">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-bold">Form fields</h2>
              <button className="btn-ghost !p-1" onClick={() => setShowForm(false)} aria-label="Close form panel"><X className="h-4 w-4" /></button>
            </div>
            {formFieldList.length === 0 && <p className="muted text-xs">This document has no fillable fields. Use "New form field" to create some; they become fillable after you save.</p>}
            {formFieldList.map(({ sid, field: f }) => (
              <label key={`${sid}-${f.name}`} className="mb-2.5 block">
                <span className="mb-0.5 block truncate text-xs font-medium" title={f.name}>{f.name}</span>
                {f.kind === 'text' && <input className="w-full rounded-md border border-ink-300 bg-white px-2 py-1 dark:border-ink-700 dark:bg-ink-950" value={String(valueOf(sid, f))} onChange={(e) => setValue(sid, f.name, e.target.value)} />}
                {f.kind === 'checkbox' && <input type="checkbox" className="accent-ember-600" checked={!!valueOf(sid, f)} onChange={(e) => setValue(sid, f.name, e.target.checked)} />}
                {(f.kind === 'dropdown' || f.kind === 'radio') && (
                  <select className="w-full rounded-md border border-ink-300 bg-white px-2 py-1 dark:border-ink-700 dark:bg-ink-950" value={String(valueOf(sid, f))} onChange={(e) => setValue(sid, f.name, e.target.value)}>
                    <option value="">(none)</option>
                    {f.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                )}
                {(f.kind === 'button' || f.kind === 'signature' || f.kind === 'unknown') && <span className="muted text-xs">{f.kind} field, not editable here</span>}
              </label>
            ))}
            {formFieldList.length > 0 && <p className="muted mt-3 text-xs">Values are written into the PDF when you save.</p>}
          </aside>
        )}
      </div>

      <PdfDialogHost name={dialog} doc={docApi} close={() => setDialog(null)} />
      {overlays}
    </div>
  );
}
