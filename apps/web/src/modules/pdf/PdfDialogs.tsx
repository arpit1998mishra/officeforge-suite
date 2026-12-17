/**
 * OfficeForge Suite - PDF Studio dialogs
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Check, errorMessage, Field, inputClass, Modal } from '@/components/Modal';
import { runtimeBridge } from '@/services/runtimeBridge';
import { zipFiles } from '@/lib/zip';
import {
  addBatesNumbers, addHeaderFooter, addPageNumbers, addWatermark, bookmarkGroups, cropMargins, everyN, loadSource, parseRanges,
  protectPdf, readMetadata, scrubMetadata, splitByGroups, splitBySize, writeMetadata,
  type Corner, type FieldKind, type Metadata, type NewField, type Part,
} from './engine';

export type PdfDialogName = 'split' | 'watermark' | 'numbers' | 'headerFooter' | 'bates' | 'crop' | 'metadata' | 'protect' | 'signature' | 'stamp' | 'field';

export interface DocApi {
  name: string;
  pageCount: number;
  /** The document as it stands, annotations included. */
  bake(): Promise<Uint8Array>;
  /** Swap the open document for new bytes (undoable). */
  replace(bytes: Uint8Array, message: string): Promise<void>;
  notify(message: string, kind?: 'info' | 'error'): void;
  placeImage(dataUrl: string): void;
  placeStamp(text: string, color: string): void;
  startField(field: NewField): void;
}

interface P {
  doc: DocApi;
  close(): void;
}

const PDF_FILTER = [{ name: 'PDF', extensions: ['pdf'] }];
const stem = (name: string) => name.replace(/\.pdf$/i, '');
const CORNERS: [Corner, string][] = [
  ['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'],
  ['top-center', 'Top centre'], ['top-right', 'Top right'], ['top-left', 'Top left'],
];

function useRun(doc: DocApi, close: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>, keepOpen = false) => {
    setBusy(true);
    try {
      await fn();
      if (!keepOpen) close();
    } catch (err) {
      doc.notify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

const Buttons = ({ close, busy, label, onClick, disabled }: { close(): void; busy: boolean; label: string; onClick(): void; disabled?: boolean }) => (
  <>
    <button className="btn-secondary" onClick={close}>Cancel</button>
    <button className="btn-primary" onClick={onClick} disabled={busy || disabled}>{busy ? 'Working…' : label}</button>
  </>
);

const Num = ({ label, value, onChange, min = 0, step = 1 }: { label: string; value: number; onChange(v: number): void; min?: number; step?: number }) => (
  <Field label={label}><input type="number" className={inputClass} value={value} min={min} step={step} onChange={(e) => onChange(Number(e.target.value))} /></Field>
);

const Position = ({ value, onChange }: { value: Corner; onChange(v: Corner): void }) => (
  <Field label="Position">
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value as Corner)}>
      {CORNERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  </Field>
);

/* --------------------------------------------------------------------- split */

function SplitDialog({ doc, close }: P) {
  const [mode, setMode] = useState<'ranges' | 'every' | 'bookmarks' | 'size'>('ranges');
  const [ranges, setRanges] = useState(`1-${Math.max(1, Math.floor(doc.pageCount / 2))}, ${Math.min(doc.pageCount, Math.floor(doc.pageCount / 2) + 1)}-${doc.pageCount}`);
  const [every, setEvery] = useState(1);
  const [sizeMb, setSizeMb] = useState(5);
  const { busy, run } = useRun(doc, close);

  const split = () =>
    run(async () => {
      const bytes = await doc.bake();
      const base = stem(doc.name);
      let parts: Part[];
      if (mode === 'ranges') parts = await splitByGroups(bytes, parseRanges(ranges, doc.pageCount), base);
      else if (mode === 'every') parts = await splitByGroups(bytes, everyN(doc.pageCount, every), base);
      else if (mode === 'size') {
        if (!(sizeMb > 0)) throw new Error('Enter a maximum size above zero');
        parts = await splitBySize(bytes, sizeMb * 1024 * 1024, base);
      } else {
        const source = await loadSource(doc.name, bytes);
        const { groups, names } = await bookmarkGroups(source);
        parts = await splitByGroups(bytes, groups, base, names);
      }
      const saved = await runtimeBridge.saveFile(`${base} - split.zip`, await zipFiles(parts), [{ name: 'ZIP archive', extensions: ['zip'] }]);
      if (saved.saved) doc.notify(`Split into ${parts.length} PDF files, saved in ${saved.location}`);
    });

  return (
    <Modal title="Split PDF" close={close} footer={<Buttons close={close} busy={busy} label="Split and save .zip" onClick={split} />}>
      <p className="muted mb-3">{doc.pageCount} pages. The parts are saved together in one .zip file.</p>
      <Field label="Split by">
        <select className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="ranges">Page ranges</option>
          <option value="every">Fixed number of pages</option>
          <option value="bookmarks">Top-level bookmarks</option>
          <option value="size">Maximum file size</option>
        </select>
      </Field>
      {mode === 'ranges' && <Field label="Ranges, one file per comma-separated group"><input className={inputClass} value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 4-8, 9-" /></Field>}
      {mode === 'every' && <Num label="Pages per file" value={every} min={1} onChange={setEvery} />}
      {mode === 'size' && <Num label="Maximum size of each file (MB)" value={sizeMb} min={0.1} step={0.5} onChange={setSizeMb} />}
      {mode === 'bookmarks' && <p className="muted">Each top-level bookmark starts a new file named after it.</p>}
    </Modal>
  );
}

/* ----------------------------------------------------------------- watermark */

function WatermarkDialog({ doc, close }: P) {
  const [text, setText] = useState('CONFIDENTIAL');
  const [image, setImage] = useState<{ name: string; bytes: Uint8Array; type: 'png' | 'jpg' } | null>(null);
  const [opacity, setOpacity] = useState(0.2);
  const [rotation, setRotation] = useState(45);
  const [size, setSize] = useState(54);
  const [color, setColor] = useState('#c62308');
  const [tile, setTile] = useState(false);
  const { busy, run } = useRun(doc, close);

  const pick = async () => {
    const [file] = await runtimeBridge.openFiles({ filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (file) setImage({ name: file.name, bytes: await file.bytes(), type: /\.png$/i.test(file.name) ? 'png' : 'jpg' });
  };
  const apply = () =>
    run(async () => {
      const out = await addWatermark(await doc.bake(), { text, image: image?.bytes ?? null, imageType: image?.type ?? 'png', opacity, rotation, size, color, tile });
      await doc.replace(out, 'Watermark added to every page');
    });

  return (
    <Modal title="Add watermark" close={close} footer={<Buttons close={close} busy={busy} label="Add watermark" onClick={apply} />}>
      <Field label="Text"><input className={inputClass} value={text} onChange={(e) => setText(e.target.value)} disabled={!!image} /></Field>
      <div className="mb-3 flex items-center gap-2">
        <button className="btn-secondary !py-1.5" onClick={pick}>{image ? image.name : 'Use an image instead'}</button>
        {image && <button className="btn-ghost !p-1.5" onClick={() => setImage(null)} aria-label="Remove image"><Trash2 className="h-4 w-4" /></button>}
      </div>
      <div className="grid grid-cols-2 gap-x-3">
        <Num label={image ? 'Size' : 'Font size'} value={size} min={6} onChange={setSize} />
        <Num label="Rotation (degrees)" value={rotation} min={-180} onChange={setRotation} />
        <Field label={`Opacity: ${Math.round(opacity * 100)}%`}><input type="range" min={0.05} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-full accent-ember-600" /></Field>
        {!image && <Field label="Colour"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-full cursor-pointer" /></Field>}
      </div>
      <Check label="Tile across the whole page" checked={tile} onChange={setTile} />
    </Modal>
  );
}

/* ------------------------------------------------- numbers, header/footer, Bates */

function NumbersDialog({ doc, close }: P) {
  const [format, setFormat] = useState('Page {n} of {total}');
  const [position, setPosition] = useState<Corner>('bottom-center');
  const [start, setStart] = useState(1);
  const [size, setSize] = useState(10);
  const [margin, setMargin] = useState(28);
  const [skipFirst, setSkipFirst] = useState(false);
  const { busy, run } = useRun(doc, close);
  const apply = () => run(async () => doc.replace(await addPageNumbers(await doc.bake(), { format, position, start, size, margin, skipFirst }), 'Page numbers added'));
  return (
    <Modal title="Add page numbers" close={close} footer={<Buttons close={close} busy={busy} label="Add page numbers" onClick={apply} />}>
      <Field label="Format ({n} = page number, {total} = page count)"><input className={inputClass} value={format} onChange={(e) => setFormat(e.target.value)} /></Field>
      <Position value={position} onChange={setPosition} />
      <div className="grid grid-cols-3 gap-x-3">
        <Num label="Start at" value={start} onChange={setStart} />
        <Num label="Font size" value={size} min={4} onChange={setSize} />
        <Num label="Margin (pt)" value={margin} onChange={setMargin} />
      </div>
      <Check label="Skip the first page (cover)" checked={skipFirst} onChange={setSkipFirst} />
    </Modal>
  );
}

function HeaderFooterDialog({ doc, close }: P) {
  const [v, setV] = useState({ headerLeft: '', headerCenter: '{file}', headerRight: '{date}', footerLeft: '', footerCenter: 'Page {n} of {total}', footerRight: '' });
  const [size, setSize] = useState(9);
  const [margin, setMargin] = useState(24);
  const { busy, run } = useRun(doc, close);
  const apply = () => run(async () => doc.replace(await addHeaderFooter(await doc.bake(), { ...v, size, margin, fileName: stem(doc.name) }), 'Header and footer added'));
  const cell = (key: keyof typeof v, label: string) => (
    <Field label={label}><input className={inputClass} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></Field>
  );
  return (
    <Modal title="Header and footer" close={close} footer={<Buttons close={close} busy={busy} label="Apply" onClick={apply} />}>
      <p className="muted mb-3 text-xs">Tokens: {'{n}'} page number, {'{total}'} page count, {'{date}'} today, {'{file}'} file name.</p>
      <div className="grid grid-cols-3 gap-x-3">
        {cell('headerLeft', 'Header left')}{cell('headerCenter', 'Header centre')}{cell('headerRight', 'Header right')}
        {cell('footerLeft', 'Footer left')}{cell('footerCenter', 'Footer centre')}{cell('footerRight', 'Footer right')}
      </div>
      <div className="grid grid-cols-2 gap-x-3">
        <Num label="Font size" value={size} min={4} onChange={setSize} />
        <Num label="Margin (pt)" value={margin} onChange={setMargin} />
      </div>
    </Modal>
  );
}

function BatesDialog({ doc, close }: P) {
  const [prefix, setPrefix] = useState('ABC');
  const [suffix, setSuffix] = useState('');
  const [start, setStart] = useState(1);
  const [digits, setDigits] = useState(6);
  const [position, setPosition] = useState<Corner>('bottom-right');
  const { busy, run } = useRun(doc, close);
  const apply = () =>
    run(async () => {
      const res = await addBatesNumbers(await doc.bake(), { prefix, suffix, start, digits, position, size: 9, margin: 24 });
      await doc.replace(res.bytes, `Bates numbers ${res.first} to ${res.last} added`);
    });
  return (
    <Modal title="Bates numbering" close={close} footer={<Buttons close={close} busy={busy} label="Add Bates numbers" onClick={apply} />}>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Prefix"><input className={inputClass} value={prefix} onChange={(e) => setPrefix(e.target.value)} /></Field>
        <Field label="Suffix"><input className={inputClass} value={suffix} onChange={(e) => setSuffix(e.target.value)} /></Field>
        <Num label="Start number" value={start} onChange={setStart} />
        <Num label="Digits" value={digits} min={1} onChange={setDigits} />
      </div>
      <Position value={position} onChange={setPosition} />
      <p className="muted text-xs">First page will read <span className="font-mono">{prefix}{String(start).padStart(digits, '0')}{suffix}</span></p>
    </Modal>
  );
}

function CropDialog({ doc, close }: P) {
  const [m, setM] = useState({ top: 36, right: 36, bottom: 36, left: 36 });
  const { busy, run } = useRun(doc, close);
  const apply = () => run(async () => doc.replace(await cropMargins(await doc.bake(), m), 'Margins cropped on every page'));
  return (
    <Modal title="Crop margins" close={close} footer={<Buttons close={close} busy={busy} label="Crop" onClick={apply} />}>
      <p className="muted mb-3">Trim this much from each edge of every page. 72 points = 1 inch = 25.4 mm.</p>
      <div className="grid grid-cols-2 gap-x-3">
        {(['top', 'bottom', 'left', 'right'] as const).map((k) => <Num key={k} label={`${k[0].toUpperCase()}${k.slice(1)} (pt)`} value={m[k]} onChange={(v) => setM({ ...m, [k]: v })} />)}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ metadata */

function MetadataDialog({ doc, close }: P) {
  const [meta, setMeta] = useState<Metadata | null>(null);
  const { busy, run } = useRun(doc, close);
  useEffect(() => {
    void doc.bake().then(readMetadata).then(setMeta).catch((err) => doc.notify(errorMessage(err), 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const edit = (key: 'title' | 'author' | 'subject' | 'keywords', label: string) => (
    <Field label={label}><input className={inputClass} value={meta![key]} onChange={(e) => setMeta({ ...meta!, [key]: e.target.value })} /></Field>
  );
  return (
    <Modal
      title="Document metadata"
      close={close}
      footer={
        <>
          <button className="btn-secondary mr-auto" disabled={busy || !meta} onClick={() => run(async () => doc.replace(await scrubMetadata(await doc.bake()), 'All metadata removed'))}>Remove all metadata</button>
          <Buttons close={close} busy={busy} label="Save changes" disabled={!meta} onClick={() => run(async () => doc.replace(await writeMetadata(await doc.bake(), meta!), 'Metadata updated'))} />
        </>
      }
    >
      {!meta ? <p>Reading metadata…</p> : (
        <>
          {edit('title', 'Title')}{edit('author', 'Author')}{edit('subject', 'Subject')}{edit('keywords', 'Keywords (comma-separated)')}
          <dl className="muted mt-2 grid grid-cols-[110px_1fr] gap-y-1 text-xs">
            <dt>Created with</dt><dd>{meta.creator || 'Not recorded'}</dd>
            <dt>PDF producer</dt><dd>{meta.producer || 'Not recorded'}</dd>
            <dt>Created</dt><dd>{meta.created || 'Not recorded'}</dd>
            <dt>Modified</dt><dd>{meta.modified || 'Not recorded'}</dd>
            <dt>Pages</dt><dd>{meta.pages}</dd>
          </dl>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------- protect */

function ProtectDialog({ doc, close }: P) {
  const [user, setUser] = useState('');
  const [owner, setOwner] = useState('');
  const [perms, setPerms] = useState({ print: true, modify: false, copy: false, annotate: false, fillForms: true });
  const { busy, run } = useRun(doc, close);
  const apply = () =>
    run(async () => {
      const out = await protectPdf(await doc.bake(), user, owner, perms);
      const saved = await runtimeBridge.saveFile(`${stem(doc.name)} - protected.pdf`, out, PDF_FILTER);
      if (saved.saved) doc.notify(`Protected copy saved: ${saved.location}. Keep the password safe; it cannot be recovered.`);
    });
  return (
    <Modal title="Protect with a password" close={close} footer={<Buttons close={close} busy={busy} label="Save protected copy" onClick={apply} disabled={!user && !owner} />}>
      <p className="muted mb-3">Saves an AES-256 encrypted copy. The open document stays unlocked so you can keep editing.</p>
      <Field label="Password to open the file (leave empty to allow opening)"><input type="password" autoComplete="new-password" className={inputClass} value={user} onChange={(e) => setUser(e.target.value)} /></Field>
      <Field label="Permissions password (needed to change the restrictions below)"><input type="password" autoComplete="new-password" className={inputClass} value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
      <div className="mt-1 mb-1 text-xs font-medium">People who open the file may:</div>
      <Check label="Print" checked={perms.print} onChange={(v) => setPerms({ ...perms, print: v })} />
      <Check label="Copy text and images" checked={perms.copy} onChange={(v) => setPerms({ ...perms, copy: v })} />
      <Check label="Fill in form fields" checked={perms.fillForms} onChange={(v) => setPerms({ ...perms, fillForms: v })} />
      <Check label="Add comments and annotations" checked={perms.annotate} onChange={(v) => setPerms({ ...perms, annotate: v })} />
      <Check label="Edit the document" checked={perms.modify} onChange={(v) => setPerms({ ...perms, modify: v })} />
    </Modal>
  );
}

/* ----------------------------------------------------------------- signature */

const SIG_KEY = 'officeforge.signatures';
const SCRIPT_FONTS = ['"Brush Script MT", "Segoe Script", cursive', '"Lucida Handwriting", "Apple Chancery", cursive', '"Snell Roundhand", "Segoe Print", cursive'];

function loadSignatures(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SIG_KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** Crop a canvas to its ink so the signature has no empty border. */
function trimmed(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d')!;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let x1 = width, y1 = height, x2 = 0, y2 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 10) {
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      if (y > y2) y2 = y;
    }
  }
  if (x2 <= x1 || y2 <= y1) return null;
  const out = document.createElement('canvas');
  out.width = x2 - x1 + 8;
  out.height = y2 - y1 + 8;
  out.getContext('2d')!.drawImage(canvas, x1, y1, x2 - x1, y2 - y1, 4, 4, x2 - x1, y2 - y1);
  return out.toDataURL('image/png');
}

function SignatureDialog({ doc, close }: P) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [saved, setSaved] = useState(loadSignatures);
  const [typed, setTyped] = useState('');
  const [font, setFont] = useState(0);
  const [color, setColor] = useState('#0b2a6f');
  const [remember, setRemember] = useState(true);
  const pad = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const use = (url: string) => {
    if (remember && !saved.includes(url)) {
      const next = [url, ...saved].slice(0, 6);
      try {
        localStorage.setItem(SIG_KEY, JSON.stringify(next));
      } catch {
        doc.notify('The signature was placed but could not be saved for reuse (browser storage is full).', 'error');
      }
    }
    doc.placeImage(url);
    close();
  };

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) * e.currentTarget.width) / box.width, ((e.clientY - box.top) * e.currentTarget.height) / box.height] as const;
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = e.currentTarget.getContext('2d')!;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...point(e));
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext('2d')!;
    ctx.lineTo(...point(e));
    ctx.stroke();
  };

  const confirm = async () => {
    if (tab === 'draw') {
      const url = pad.current && trimmed(pad.current);
      if (!url) return doc.notify('Draw your signature in the box first', 'error');
      use(url);
    } else if (tab === 'type') {
      if (!typed.trim()) return doc.notify('Type your name first', 'error');
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 240;
      const ctx = c.getContext('2d')!;
      ctx.font = `96px ${SCRIPT_FONTS[font]}`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.fillText(typed, 20, 120);
      const url = trimmed(c);
      if (url) use(url);
    } else {
      const [file] = await runtimeBridge.openFiles({ filters: [{ name: 'PNG image', extensions: ['png'] }] });
      if (!file) return;
      const bytes = await file.bytes();
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      use(`data:image/png;base64,${btoa(bin)}`);
    }
  };

  const forget = (url: string) => {
    const next = saved.filter((s) => s !== url);
    setSaved(next);
    localStorage.setItem(SIG_KEY, JSON.stringify(next));
  };

  const tabBtn = (id: typeof tab, label: string) => (
    <button type="button" onClick={() => setTab(id)} className={`cursor-pointer border-b-2 px-3 py-1.5 text-sm ${tab === id ? 'border-ember-600 font-semibold' : 'border-transparent'}`}>{label}</button>
  );

  return (
    <Modal title="Add signature" close={close} footer={<Buttons close={close} busy={false} label={tab === 'upload' ? 'Choose PNG and place' : 'Place signature'} onClick={() => void confirm()} />}>
      {saved.length > 0 && (
        <div className="mb-4">
          <div className="mb-1 text-xs font-medium">Saved signatures (stored only in this browser)</div>
          <div className="flex flex-wrap gap-2">
            {saved.map((s) => (
              <div key={s.slice(-40)} className="relative">
                <button type="button" onClick={() => { doc.placeImage(s); close(); }} className="cursor-pointer rounded-md border border-ink-300 bg-white p-1.5 hover:border-ember-500" aria-label="Use this saved signature">
                  <img src={s} alt="Saved signature" className="h-10 max-w-32 object-contain" />
                </button>
                <button type="button" onClick={() => forget(s)} className="absolute -top-1.5 -right-1.5 cursor-pointer rounded-full bg-ink-800 p-0.5 text-white" aria-label="Delete saved signature"><Trash2 className="h-3 w-3" /></button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mb-3 flex gap-1 border-b border-ink-200 dark:border-ink-800">
        {tabBtn('draw', 'Draw')}{tabBtn('type', 'Type')}{tabBtn('upload', 'Upload PNG')}
      </div>
      {tab === 'draw' && (
        <>
          <canvas ref={pad} width={760} height={260} onPointerDown={down} onPointerMove={move} onPointerUp={() => (drawing.current = false)} className="w-full touch-none rounded-md border border-ink-300 bg-white" style={{ aspectRatio: '760 / 260' }} />
          <button className="btn-ghost mt-1 !py-1" onClick={() => pad.current?.getContext('2d')!.clearRect(0, 0, 760, 260)}>Clear</button>
        </>
      )}
      {tab === 'type' && (
        <>
          <Field label="Your name"><input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          <div className="space-y-2">
            {SCRIPT_FONTS.map((f, i) => (
              <label key={f} className={`flex cursor-pointer items-center gap-3 rounded-md border bg-white px-3 py-1 ${font === i ? 'border-ember-500' : 'border-ink-300'}`}>
                <input type="radio" name="sig-font" checked={font === i} onChange={() => setFont(i)} className="accent-ember-600" />
                <span style={{ fontFamily: f, color, fontSize: 30 }}>{typed || 'Your name'}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {tab === 'upload' && <p className="muted">Choose a PNG with a transparent background. It is placed on the page and can be moved and resized.</p>}
      {tab !== 'upload' && (
        <div className="mt-3 flex items-center gap-2">
          <span className="text-xs font-medium">Ink</span>
          {['#0b2a6f', '#000000', '#c62308'].map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Ink colour ${c}`} className={`h-6 w-6 cursor-pointer rounded-full border-2 ${color === c ? 'border-ember-500' : 'border-transparent'}`} style={{ background: c }} />
          ))}
        </div>
      )}
      <div className="mt-3"><Check label="Save for reuse on this device" checked={remember} onChange={setRemember} /></div>
    </Modal>
  );
}

/* --------------------------------------------------------------------- stamp */

const STAMPS: [string, string][] = [['APPROVED', '#15803d'], ['CONFIDENTIAL', '#c62308'], ['DRAFT', '#55514a'], ['REVIEWED', '#1d4ed8'], ['PAID', '#15803d'], ['VOID', '#c62308'], ['FINAL', '#1d4ed8'], ['COPY', '#55514a']];

function StampDialog({ doc, close }: P) {
  const [custom, setCustom] = useState('');
  const [color, setColor] = useState('#c62308');
  const [withDate, setWithDate] = useState(false);
  const place = (text: string, c: string) => {
    const now = new Date();
    const stamp = withDate ? `${text}  ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : text;
    doc.placeStamp(stamp, c);
    close();
  };
  return (
    <Modal title="Add stamp" close={close} footer={<button className="btn-secondary" onClick={close}>Close</button>}>
      <Check label="Include today's date and time" checked={withDate} onChange={setWithDate} />
      <div className="mt-2 grid grid-cols-2 gap-2">
        {STAMPS.map(([text, c]) => (
          <button key={text} type="button" onClick={() => place(text, c)} className="cursor-pointer rounded-md border-2 bg-white px-3 py-2 text-sm font-bold tracking-wide" style={{ borderColor: c, color: c }}>{text}</button>
        ))}
      </div>
      <div className="mt-4 flex items-end gap-2">
        <div className="flex-1"><Field label="Custom stamp text"><input className={inputClass} value={custom} onChange={(e) => setCustom(e.target.value)} /></Field></div>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Stamp colour" className="mb-3 h-9 w-10 cursor-pointer" />
        <button className="btn-primary mb-3" disabled={!custom.trim()} onClick={() => place(custom.trim().toUpperCase(), color)}>Place</button>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- form field */

function FieldDialog({ doc, close }: P) {
  const [kind, setKind] = useState<FieldKind>('text');
  const [name, setName] = useState('');
  const [options, setOptions] = useState('');
  const start = () => {
    if (!name.trim()) return doc.notify('Give the field a name', 'error');
    const list = options.split(',').map((o) => o.trim()).filter(Boolean);
    if (kind === 'dropdown' && list.length === 0) return doc.notify('Enter the dropdown choices, separated by commas', 'error');
    if (kind === 'radio' && list.length === 0) return doc.notify('Enter the value this radio button stands for', 'error');
    doc.startField({ kind, name: name.trim(), options: list });
    close();
  };
  return (
    <Modal title="New form field" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={start}>Draw field on page</button></>}>
      <Field label="Field type">
        <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as FieldKind)}>
          <option value="text">Text field</option>
          <option value="checkbox">Checkbox</option>
          <option value="radio">Radio button</option>
          <option value="dropdown">Dropdown list</option>
        </select>
      </Field>
      <Field label={kind === 'radio' ? 'Group name (buttons with the same group name are linked)' : 'Field name'}><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {kind === 'dropdown' && <Field label="Choices, separated by commas"><input className={inputClass} value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Yes, No, Maybe" /></Field>}
      {kind === 'radio' && <Field label="Value of this button"><input className={inputClass} value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Yes" /></Field>}
      <p className="muted text-xs">After this, drag a rectangle on the page where the field should go. The field becomes fillable in the saved PDF.</p>
    </Modal>
  );
}

const DIALOGS: Record<PdfDialogName, (p: P) => ReactNode> = {
  split: SplitDialog,
  watermark: WatermarkDialog,
  numbers: NumbersDialog,
  headerFooter: HeaderFooterDialog,
  bates: BatesDialog,
  crop: CropDialog,
  metadata: MetadataDialog,
  protect: ProtectDialog,
  signature: SignatureDialog,
  stamp: StampDialog,
  field: FieldDialog,
};

export function PdfDialogHost({ name, doc, close }: { name: PdfDialogName | null; doc: DocApi; close(): void }) {
  if (!name) return null;
  const Dialog = DIALOGS[name];
  return <Dialog doc={doc} close={close} />;
}

/** Asks for the password of an encrypted file. */
export function PasswordDialog({ fileName, wrong, onSubmit, close }: { fileName: string; wrong: boolean; onSubmit(password: string): void; close(): void }) {
  const [password, setPassword] = useState('');
  return (
    <Modal title="Password required" close={close} footer={<><button className="btn-secondary" onClick={close}>Cancel</button><button className="btn-primary" onClick={() => onSubmit(password)}>Unlock</button></>}>
      <p className="mb-3"><span className="font-medium">{fileName}</span> is password-protected.</p>
      {wrong && <p className="mb-2 font-medium text-red-700 dark:text-red-400">That password is not correct. Try again.</p>}
      <Field label="Password"><input type="password" autoFocus className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSubmit(password)} /></Field>
    </Modal>
  );
}
