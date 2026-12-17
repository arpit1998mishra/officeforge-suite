/**
 * OfficeForge Suite - PDF engine: document model, rendering, export and page operations
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Rendering uses PDF.js, structural work uses pdf-lib, annotations are Fabric.js
 * objects stored per page, and encryption uses QPDF compiled to WebAssembly.
 * Everything runs on the device in both Browser Mode and Desktop Mode.
 */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { degrees, PDFDocument, PDFName, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { StaticCanvas } from 'fabric';
import { BRAND } from '@/config/brand';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type Rotation = 0 | 90 | 180 | 270;
export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown';

/** Extra Fabric properties saved with every annotation. */
export const FABRIC_PROPS = ['ofKind', 'ofField'];

export interface NewField {
  kind: FieldKind;
  name: string;
  /** Dropdown choices, or the radio option value. */
  options: string[];
}

export interface Source {
  id: number;
  name: string;
  bytes: Uint8Array;
  pdf: pdfjs.PDFDocumentProxy;
}

export interface PageModel {
  id: string;
  /** Source id, or null for a blank page. */
  source: number | null;
  index: number;
  /** Rotation added in the editor, on top of the page's own. */
  rotation: Rotation;
  /** Size in points for blank pages. */
  blank?: { width: number; height: number };
  /** Fabric canvas JSON in page-view coordinates (points, origin top-left). */
  overlay: object | null;
}

export interface FormField {
  name: string;
  kind: FieldKind | 'button' | 'signature' | 'unknown';
  value: string | boolean;
  options: string[];
}

export class PasswordRequired extends Error {
  constructor(public readonly wrong: boolean) {
    super(wrong ? 'That password is not correct' : 'This PDF is password-protected');
  }
}

let sourceSeq = 1;
let pageSeq = 1;
export const newPageId = () => `p${pageSeq++}`;

/* ----------------------------------------------------------------- loading */

export async function loadSource(name: string, bytes: Uint8Array, password?: string): Promise<Source> {
  let data = bytes;
  try {
    // PDF.js takes ownership of the buffer it is given, so hand it a copy.
    // Opening first also proves the password before anything else is tried.
    const task = pdfjs.getDocument({ data: data.slice(), password });
    let pdf = await task.promise;
    if (await isEncrypted(bytes)) {
      // pdf-lib cannot edit encrypted files, so work on a decrypted copy.
      await task.destroy();
      data = await qpdf(bytes, ['--decrypt', ...(password ? [`--password=${password}`] : [])]);
      pdf = await pdfjs.getDocument({ data: data.slice() }).promise;
    }
    return { id: sourceSeq++, name, bytes: data, pdf };
  } catch (err) {
    const e = err as { name?: string; code?: number };
    if (e?.name === 'PasswordException') throw new PasswordRequired(e.code === 2);
    throw new Error(`${name} could not be opened: ${(err as Error).message}`);
  }
}

async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  // The trailer of an encrypted file carries an /Encrypt entry.
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  if (/\/Encrypt\b/.test(tail)) return true;
  try {
    await PDFDocument.load(bytes, { updateMetadata: false });
    return false;
  } catch (err) {
    return /encrypt/i.test((err as Error).message);
  }
}

export function pagesOf(source: Source): PageModel[] {
  return Array.from({ length: source.pdf.numPages }, (_, index) => ({
    id: newPageId(),
    source: source.id,
    index,
    rotation: 0 as Rotation,
    overlay: null,
  }));
}

export const blankPage = (width = 595.28, height = 841.89): PageModel => ({
  id: newPageId(),
  source: null,
  index: 0,
  rotation: 0,
  blank: { width, height },
  overlay: null,
});

/* --------------------------------------------------------------- rendering */

export interface ViewSize {
  width: number;
  height: number;
}

const norm = (deg: number) => ((((deg % 360) + 360) % 360) as Rotation);

/** Size of a page as the reader sees it, in points. */
export async function viewSize(page: PageModel, sources: Map<number, Source>): Promise<ViewSize> {
  if (page.source === null) {
    const { width, height } = page.blank!;
    return page.rotation % 180 === 0 ? { width, height } : { width: height, height: width };
  }
  const p = await sources.get(page.source)!.pdf.getPage(page.index + 1);
  const vp = p.getViewport({ scale: 1, rotation: norm(p.rotate + page.rotation) });
  return { width: vp.width, height: vp.height };
}

export async function renderPage(page: PageModel, sources: Map<number, Source>, canvas: HTMLCanvasElement, scale: number): Promise<ViewSize> {
  const size = await viewSize(page, sources);
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (page.source !== null) {
    const p = await sources.get(page.source)!.pdf.getPage(page.index + 1);
    const viewport = p.getViewport({ scale, rotation: norm(p.rotate + page.rotation) });
    await p.render({ canvas, canvasContext: ctx, viewport }).promise;
  }
  return size;
}

export interface TextHit {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontFamily: string;
}

/** Text runs on a page in view coordinates, for click-to-edit. */
export async function textRuns(page: PageModel, sources: Map<number, Source>): Promise<TextHit[]> {
  if (page.source === null) return [];
  const p = await sources.get(page.source)!.pdf.getPage(page.index + 1);
  const viewport = p.getViewport({ scale: 1, rotation: norm(p.rotate + page.rotation) });
  const content = await p.getTextContent();
  const runs: TextHit[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const height = Math.hypot(tx[2], tx[3]);
    const style = content.styles[item.fontName];
    const family = style?.fontFamily ?? 'sans-serif';
    runs.push({
      text: item.str,
      left: tx[4],
      top: tx[5] - height,
      width: item.width,
      height,
      fontFamily: /mono/i.test(family) ? 'Courier New' : /serif/i.test(family) && !/sans/i.test(family) ? 'Times New Roman' : 'Helvetica',
    });
  }
  return runs;
}

/* ------------------------------------------------------- overlay rasterizing */

interface OverlayJson {
  objects?: Record<string, unknown>[];
}

const hasObjects = (o: object | null): o is OverlayJson => !!o && Array.isArray((o as OverlayJson).objects) && (o as OverlayJson).objects!.length > 0;
export const hasRedaction = (o: object | null) => hasObjects(o) && o.objects!.some((x) => x.ofKind === 'redact');
const fieldObjects = (o: object | null) => (hasObjects(o) ? o.objects!.filter((x) => x.ofField) : []);

/** An unrotated whiteout box. These are drawn as vector shapes so their edges stay perfectly clean. */
const isFlatWhiteout = (x: Record<string, unknown>) => x.ofKind === 'whiteout' && x.type === 'Rect' && !Number(x.angle ?? 0);

/** Paint a page's annotations (without form-field placeholders) to a PNG. */
async function overlayPng(overlay: object, size: ViewSize, multiplier: number, skipWhiteouts = false): Promise<string | null> {
  const json = overlay as OverlayJson;
  const objects = (json.objects ?? []).filter((x) => !x.ofField && !(skipWhiteouts && isFlatWhiteout(x)));
  if (objects.length === 0) return null;
  const el = document.createElement('canvas');
  const canvas = new StaticCanvas(el, { width: size.width, height: size.height });
  await canvas.loadFromJSON({ ...json, objects });
  canvas.renderAll();
  const url = canvas.toDataURL({ format: 'png', multiplier });
  await canvas.dispose();
  return url;
}

const dataUrlBytes = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));

/* ------------------------------------------------------- coordinate mapping */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Convert a point in view space (y from the top) to pdf-lib user space. */
function viewToUser(vx: number, vy: number, box: Box, r: Rotation): [number, number] {
  switch (r) {
    case 90:
      return [box.x + vy, box.y + vx];
    case 180:
      return [box.x + box.width - vx, box.y + vy];
    case 270:
      return [box.x + box.width - vy, box.y + box.height - vx];
    default:
      return [box.x + vx, box.y + box.height - vy];
  }
}

const pageRotation = (p: PDFPage) => norm(p.getRotation().angle);
const pageView = (p: PDFPage): ViewSize => {
  const box = p.getCropBox();
  return pageRotation(p) % 180 === 0 ? { width: box.width, height: box.height } : { width: box.height, height: box.width };
};

/** Draw an image so it appears upright at a view-space rectangle, whatever the page rotation. */
function drawImageInView(p: PDFPage, image: PDFImage, left: number, top: number, width: number, height: number, opacity = 1, angle = 0) {
  const r = pageRotation(p);
  const [x, y] = viewToUser(left, top + height, p.getCropBox(), r);
  p.drawImage(image, { x, y, width, height, rotate: degrees(r + angle), opacity });
}

function drawTextInView(p: PDFPage, text: string, left: number, baseline: number, font: PDFFont, size: number, color = rgb(0.1, 0.1, 0.1), opacity = 1, angle = 0) {
  const r = pageRotation(p);
  const [x, y] = viewToUser(left, baseline, p.getCropBox(), r);
  p.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(r + angle) });
}

/* ------------------------------------------------------------------- export */

export interface BuildOptions {
  /** Form values keyed by source id, then field name. */
  formValues: Record<number, Record<string, string | boolean>>;
  flattenForms: boolean;
}

export interface BuildResult {
  bytes: Uint8Array;
  /** Notes about what changed on the way out (for example flattened forms). */
  notes: string[];
}

function applyFormValues(doc: PDFDocument, values: Record<string, string | boolean> | undefined) {
  if (!values) return;
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values)) {
    const field = form.getFieldMaybe(name);
    if (!field) continue;
    const type = field.constructor.name;
    try {
      if (type === 'PDFTextField') form.getTextField(name).setText(String(value));
      else if (type === 'PDFCheckBox') (value ? form.getCheckBox(name).check() : form.getCheckBox(name).uncheck());
      else if (type === 'PDFDropdown' && value) form.getDropdown(name).select(String(value));
      else if (type === 'PDFRadioGroup' && value) form.getRadioGroup(name).select(String(value));
      else if (type === 'PDFOptionList' && value) form.getOptionList(name).select(String(value));
    } catch {
      /* a value that no longer fits the field is skipped */
    }
  }
}

function addNewFields(doc: PDFDocument, p: PDFPage, overlay: object | null) {
  const form = doc.getForm();
  const r = pageRotation(p);
  const box = p.getCropBox();
  const taken = new Set(form.getFields().map((f) => f.getName()));
  for (const obj of fieldObjects(overlay)) {
    const spec = obj.ofField as NewField;
    const left = Number(obj.left);
    const top = Number(obj.top);
    const width = Number(obj.width) * Number(obj.scaleX ?? 1);
    const height = Number(obj.height) * Number(obj.scaleY ?? 1);
    // Corners in user space; the widget rectangle is their bounding box.
    const [x1, y1] = viewToUser(left, top, box, r);
    const [x2, y2] = viewToUser(left + width, top + height, box, r);
    const rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), rotate: degrees(r), borderWidth: 1, borderColor: rgb(0.45, 0.45, 0.45) };
    let name = spec.name.trim() || spec.kind;
    if (spec.kind === 'radio') {
      const group = taken.has(name) ? form.getRadioGroup(name) : form.createRadioGroup(name);
      taken.add(name);
      group.addOptionToPage(spec.options[0] || `option${group.getOptions().length + 1}`, p, rect);
      continue;
    }
    for (let n = 2; taken.has(name); n++) name = `${spec.name.trim() || spec.kind}_${n}`;
    taken.add(name);
    if (spec.kind === 'text') form.createTextField(name).addToPage(p, rect);
    else if (spec.kind === 'checkbox') form.createCheckBox(name).addToPage(p, rect);
    else {
      const dd = form.createDropdown(name);
      dd.addOptions(spec.options.length ? spec.options : ['Option 1']);
      dd.addToPage(p, rect);
    }
  }
}

/** Replace a page with a picture of itself so nothing under a redaction survives. */
async function rasterize(page: PageModel, sources: Map<number, Source>, out: PDFDocument, size: ViewSize): Promise<PDFPage> {
  const canvas = document.createElement('canvas');
  const scale = 200 / 72; // 200 dpi
  await renderPage(page, sources, canvas, scale);
  const png = page.overlay ? await overlayPng(page.overlay, size, scale) : null;
  if (png) {
    const img = new Image();
    img.src = png;
    await img.decode();
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  const jpeg = await out.embedJpg(dataUrlBytes(canvas.toDataURL('image/jpeg', 0.9)));
  const p = out.addPage([size.width, size.height]);
  p.drawImage(jpeg, { x: 0, y: 0, width: size.width, height: size.height });
  return p;
}

/** Assemble the edited document into PDF bytes. */
export async function buildPdf(pages: PageModel[], sources: Map<number, Source>, options: BuildOptions): Promise<BuildResult> {
  if (pages.length === 0) throw new Error('The document has no pages');
  const notes: string[] = [];
  const used = [...new Set(pages.map((p) => p.source).filter((s): s is number => s !== null))];

  // Untouched page order from one file: edit that file in place, which keeps its form interactive.
  const single = used.length === 1 ? sources.get(used[0])! : null;
  const inPlace = !!single && pages.length === single.pdf.numPages && pages.every((p, i) => p.source === single.id && p.index === i) && !pages.some((p) => hasRedaction(p.overlay));

  let out: PDFDocument;
  const outPages: PDFPage[] = [];

  if (inPlace) {
    out = await PDFDocument.load(single!.bytes);
    applyFormValues(out, options.formValues[single!.id]);
    outPages.push(...out.getPages());
    pages.forEach((p, i) => p.rotation && outPages[i].setRotation(degrees(norm(outPages[i].getRotation().angle + p.rotation))));
  } else {
    out = await PDFDocument.create();
    const loaded = new Map<number, PDFDocument>();
    for (const id of used) {
      const doc = await PDFDocument.load(sources.get(id)!.bytes);
      const form = doc.getForm();
      if (form.getFields().length > 0) {
        // Form fields do not survive being copied between files, so bake their values into the pages.
        applyFormValues(doc, options.formValues[id]);
        form.flatten();
        notes.push(`Form fields from ${sources.get(id)!.name} were flattened because the pages were reorganised.`);
      }
      loaded.set(id, doc);
    }
    for (const page of pages) {
      const size = await viewSize(page, sources);
      if (hasRedaction(page.overlay)) {
        outPages.push(await rasterize(page, sources, out, size));
        continue;
      }
      if (page.source === null) {
        outPages.push(out.addPage([page.blank!.width, page.blank!.height]));
      } else {
        const [copy] = await out.copyPages(loaded.get(page.source)!, [page.index]);
        outPages.push(out.addPage(copy));
      }
      const added = outPages[outPages.length - 1];
      if (page.rotation) added.setRotation(degrees(norm(added.getRotation().angle + page.rotation)));
    }
    if (pages.some((p) => hasRedaction(p.overlay))) notes.push('Redacted pages were converted to images, so the hidden content is permanently removed and their text is no longer selectable.');
  }

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!page.overlay) continue;
    const target = outPages[i];
    if (!hasRedaction(page.overlay)) {
      const size = pageView(target);
      const r = pageRotation(target);
      const box = target.getCropBox();
      for (const w of ((page.overlay as OverlayJson).objects ?? []).filter(isFlatWhiteout)) {
        const [x1, y1] = viewToUser(Number(w.left), Number(w.top), box, r);
        const [x2, y2] = viewToUser(Number(w.left) + Number(w.width) * Number(w.scaleX ?? 1), Number(w.top) + Number(w.height) * Number(w.scaleY ?? 1), box, r);
        target.drawRectangle({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), color: rgb(1, 1, 1) });
      }
      const png = await overlayPng(page.overlay, size, 3, true);
      if (png) drawImageInView(target, await out.embedPng(dataUrlBytes(png)), 0, 0, size.width, size.height);
    }
    addNewFields(out, target, page.overlay);
  }

  if (options.flattenForms) {
    out.getForm().flatten();
    notes.push('Form fields were flattened into the pages.');
  }
  out.setProducer(`${BRAND.name} - ${BRAND.author} (${BRAND.websiteLabel})`);
  out.setModificationDate(new Date());
  return { bytes: await out.save(), notes };
}

/* ---------------------------------------------------------------- form read */

export async function readFormFields(source: Source): Promise<FormField[]> {
  const doc = await PDFDocument.load(source.bytes, { updateMetadata: false });
  const form = doc.getForm();
  return form.getFields().map((f) => {
    const name = f.getName();
    switch (f.constructor.name) {
      case 'PDFTextField':
        return { name, kind: 'text', value: form.getTextField(name).getText() ?? '', options: [] };
      case 'PDFCheckBox':
        return { name, kind: 'checkbox', value: form.getCheckBox(name).isChecked(), options: [] };
      case 'PDFDropdown':
        return { name, kind: 'dropdown', value: form.getDropdown(name).getSelected()[0] ?? '', options: form.getDropdown(name).getOptions() };
      case 'PDFOptionList':
        return { name, kind: 'dropdown', value: form.getOptionList(name).getSelected()[0] ?? '', options: form.getOptionList(name).getOptions() };
      case 'PDFRadioGroup':
        return { name, kind: 'radio', value: form.getRadioGroup(name).getSelected() ?? '', options: form.getRadioGroup(name).getOptions() };
      case 'PDFButton':
        return { name, kind: 'button', value: '', options: [] };
      case 'PDFSignature':
        return { name, kind: 'signature', value: '', options: [] };
      default:
        return { name, kind: 'unknown', value: '', options: [] };
    }
  });
}

/* ------------------------------------------------------- whole-file operations */

export type Corner = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

function hexColor(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? ['', '33', '33', '33'];
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

/** WinAnsi cannot encode every character; replace the ones it cannot draw. */
function encodable(font: PDFFont, text: string): string {
  return [...text].map((ch) => {
    try {
      font.encodeText(ch);
      return ch;
    } catch {
      return '?';
    }
  }).join('');
}

function placeLine(p: PDFPage, text: string, corner: Corner, font: PDFFont, size: number, margin: number, color = rgb(0.2, 0.2, 0.2)) {
  if (!text) return;
  const view = pageView(p);
  const safe = encodable(font, text);
  const w = font.widthOfTextAtSize(safe, size);
  const left = corner.endsWith('left') ? margin : corner.endsWith('right') ? view.width - margin - w : (view.width - w) / 2;
  const baseline = corner.startsWith('top') ? margin + size * 0.8 : view.height - margin;
  drawTextInView(p, safe, left, baseline, font, size, color);
}

export interface WatermarkOptions {
  text: string;
  image: Uint8Array | null;
  imageType: 'png' | 'jpg';
  opacity: number;
  rotation: number;
  size: number;
  color: string;
  tile: boolean;
}

export async function addWatermark(bytes: Uint8Array, o: WatermarkOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const image = o.image ? (o.imageType === 'png' ? await doc.embedPng(o.image) : await doc.embedJpg(o.image)) : null;
  if (!image && !o.text.trim()) throw new Error('Enter watermark text or choose an image');
  const text = encodable(font, o.text);
  const rad = (o.rotation * Math.PI) / 180;

  for (const p of doc.getPages()) {
    const view = pageView(p);
    const w = image ? o.size * 4 : font.widthOfTextAtSize(text, o.size);
    const h = image ? (o.size * 4 * image.height) / image.width : o.size;
    const stamp = (cx: number, cy: number) => {
      // Rotate about the centre: find where the unrotated bottom-left corner lands.
      const dx = -w / 2;
      const dy = h / 2;
      const left = cx + dx * Math.cos(rad) + dy * Math.sin(rad);
      const bottom = cy - dx * Math.sin(rad) + dy * Math.cos(rad);
      if (image) drawImageInView(p, image, left, bottom - h, w, h, o.opacity, o.rotation);
      else drawTextInView(p, text, left, bottom - h * 0.25, font, o.size, hexColor(o.color), o.opacity, o.rotation);
    };
    if (o.tile) {
      const stepX = Math.max(w * 1.4, 120);
      const stepY = Math.max(h * 5, 110);
      for (let y = stepY / 2, row = 0; y < view.height + stepY; y += stepY, row++) {
        for (let x = (row % 2) * (stepX / 2); x < view.width + stepX; x += stepX) stamp(x, y);
      }
    } else stamp(view.width / 2, view.height / 2);
  }
  return doc.save();
}

export interface NumberingOptions {
  /** Tokens: {n} page number, {total} page count. */
  format: string;
  position: Corner;
  start: number;
  size: number;
  margin: number;
  skipFirst: boolean;
}

export async function addPageNumbers(bytes: Uint8Array, o: NumberingOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    if (o.skipFirst && i === 0) return;
    const n = o.start + i - (o.skipFirst ? 1 : 0);
    const total = pages.length - (o.skipFirst ? 1 : 0) + o.start - 1;
    placeLine(p, o.format.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(total)), o.position, font, o.size, o.margin);
  });
  return doc.save();
}

export interface HeaderFooterOptions {
  /** Each accepts tokens {n}, {total}, {date}, {file}. */
  headerLeft: string;
  headerCenter: string;
  headerRight: string;
  footerLeft: string;
  footerCenter: string;
  footerRight: string;
  size: number;
  margin: number;
  fileName: string;
}

export async function addHeaderFooter(bytes: Uint8Array, o: HeaderFooterOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const date = new Date().toLocaleDateString();
  pages.forEach((p, i) => {
    const fill = (t: string) => t.replace(/\{n\}/g, String(i + 1)).replace(/\{total\}/g, String(pages.length)).replace(/\{date\}/g, date).replace(/\{file\}/g, o.fileName);
    placeLine(p, fill(o.headerLeft), 'top-left', font, o.size, o.margin);
    placeLine(p, fill(o.headerCenter), 'top-center', font, o.size, o.margin);
    placeLine(p, fill(o.headerRight), 'top-right', font, o.size, o.margin);
    placeLine(p, fill(o.footerLeft), 'bottom-left', font, o.size, o.margin);
    placeLine(p, fill(o.footerCenter), 'bottom-center', font, o.size, o.margin);
    placeLine(p, fill(o.footerRight), 'bottom-right', font, o.size, o.margin);
  });
  return doc.save();
}

export interface BatesOptions {
  prefix: string;
  suffix: string;
  start: number;
  digits: number;
  position: Corner;
  size: number;
  margin: number;
}

export async function addBatesNumbers(bytes: Uint8Array, o: BatesOptions): Promise<{ bytes: Uint8Array; first: string; last: string }> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Courier);
  const label = (i: number) => `${o.prefix}${String(o.start + i).padStart(o.digits, '0')}${o.suffix}`;
  const pages = doc.getPages();
  pages.forEach((p, i) => placeLine(p, label(i), o.position, font, o.size, o.margin, rgb(0, 0, 0)));
  return { bytes: await doc.save(), first: label(0), last: label(pages.length - 1) };
}

/** Trim the visible area of every page by the given margins (points, in view orientation). */
export async function cropMargins(bytes: Uint8Array, m: { top: number; right: number; bottom: number; left: number }): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  for (const p of doc.getPages()) {
    const box = p.getCropBox();
    const r = pageRotation(p);
    // Turn view-space margins into user-space ones.
    const [t, rt, b, l] = r === 90 ? [m.left, m.top, m.right, m.bottom] : r === 180 ? [m.bottom, m.left, m.top, m.right] : r === 270 ? [m.right, m.bottom, m.left, m.top] : [m.top, m.right, m.bottom, m.left];
    const width = box.width - l - rt;
    const height = box.height - t - b;
    if (width < 20 || height < 20) throw new Error('Those margins would leave almost nothing of the page');
    p.setCropBox(box.x + l, box.y + b, width, height);
  }
  return doc.save();
}

export interface Metadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  created: string;
  modified: string;
  pages: number;
}

export async function readMetadata(bytes: Uint8Array): Promise<Metadata> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const iso = (d?: Date) => (d && !Number.isNaN(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '');
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? '',
    created: iso(doc.getCreationDate()),
    modified: iso(doc.getModificationDate()),
    pages: doc.getPageCount(),
  };
}

export async function writeMetadata(bytes: Uint8Array, m: Pick<Metadata, 'title' | 'author' | 'subject' | 'keywords'>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  doc.setTitle(m.title);
  doc.setAuthor(m.author);
  doc.setSubject(m.subject);
  doc.setKeywords(m.keywords.split(',').map((k) => k.trim()).filter(Boolean));
  return doc.save();
}

/** Remove the document information dictionary and the XMP metadata stream. */
export async function scrubMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.context.trailerInfo.Info = undefined;
  doc.catalog.delete(PDFName.of('Metadata'));
  return doc.save();
}

/* --------------------------------------------------------------------- split */

export interface Part {
  name: string;
  bytes: Uint8Array;
}

/** "1-3, 5, 8-" -> zero-based page lists, one per comma-separated group. */
export function parseRanges(text: string, pageCount: number): number[][] {
  const groups = text.split(',').map((s) => s.trim()).filter(Boolean);
  if (groups.length === 0) throw new Error('Enter at least one page range, for example 1-3, 5, 8-10');
  return groups.map((g) => {
    const m = /^(\d+)?\s*(-)?\s*(\d+)?$/.exec(g);
    if (!m || (!m[1] && !m[3])) throw new Error(`"${g}" is not a valid page range`);
    const from = m[1] ? Number(m[1]) : 1;
    const to = m[2] ? (m[3] ? Number(m[3]) : pageCount) : from;
    if (from < 1 || to > pageCount || from > to) throw new Error(`"${g}" is outside this document (1-${pageCount})`);
    return Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
  });
}

async function extract(src: PDFDocument, indices: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, indices)) out.addPage(p);
  return out.save();
}

const label = (indices: number[]) => (indices.length === 1 ? `page ${indices[0] + 1}` : `pages ${indices[0] + 1}-${indices[indices.length - 1] + 1}`);

export async function splitByGroups(bytes: Uint8Array, groups: number[][], stem: string, names?: string[]): Promise<Part[]> {
  const src = await PDFDocument.load(bytes);
  const parts: Part[] = [];
  for (let i = 0; i < groups.length; i++) {
    const clean = (names?.[i] ?? label(groups[i])).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
    parts.push({ name: `${stem} - ${String(i + 1).padStart(2, '0')} ${clean}.pdf`, bytes: await extract(src, groups[i]) });
  }
  return parts;
}

export function everyN(pageCount: number, n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new Error('Pages per file must be a whole number of at least 1');
  const groups: number[][] = [];
  for (let i = 0; i < pageCount; i += n) groups.push(Array.from({ length: Math.min(n, pageCount - i) }, (_, k) => i + k));
  return groups;
}

/** Top-level bookmarks become split points. */
export async function bookmarkGroups(source: Source): Promise<{ groups: number[][]; names: string[] }> {
  const outline = await source.pdf.getOutline();
  if (!outline || outline.length === 0) throw new Error('This PDF has no bookmarks to split by');
  const starts: { page: number; title: string }[] = [];
  for (const item of outline) {
    const dest = typeof item.dest === 'string' ? await source.pdf.getDestination(item.dest) : item.dest;
    if (!dest || !dest[0]) continue;
    const page = typeof dest[0] === 'number' ? dest[0] : await source.pdf.getPageIndex(dest[0]);
    if (!starts.some((s) => s.page === page)) starts.push({ page, title: item.title });
  }
  starts.sort((a, b) => a.page - b.page);
  if (starts.length === 0) throw new Error('The bookmarks in this PDF do not point to pages');
  if (starts[0].page > 0) starts.unshift({ page: 0, title: 'Front matter' });
  const total = source.pdf.numPages;
  return {
    groups: starts.map((s, i) => Array.from({ length: (starts[i + 1]?.page ?? total) - s.page }, (_, k) => s.page + k)),
    names: starts.map((s) => s.title),
  };
}

/** Greedy split: add pages to a part until the next one would push it past the limit. */
export async function splitBySize(bytes: Uint8Array, maxBytes: number, stem: string): Promise<Part[]> {
  const src = await PDFDocument.load(bytes);
  const total = src.getPageCount();
  const groups: number[][] = [];
  let current: number[] = [];
  for (let i = 0; i < total; i++) {
    const candidate = [...current, i];
    if (current.length > 0 && (await extract(src, candidate)).length > maxBytes) {
      groups.push(current);
      current = [i];
    } else current = candidate;
  }
  if (current.length) groups.push(current);
  return splitByGroups(bytes, groups, stem);
}

/* ----------------------------------------------------------------- security */

interface QpdfModule {
  FS: { writeFile(path: string, data: Uint8Array): void; readFile(path: string): Uint8Array };
  callMain(args: string[]): number;
}

/** Run QPDF on one file. Arguments are placed before the input and output paths. */
async function qpdf(input: Uint8Array, args: string[]): Promise<Uint8Array> {
  const [{ default: createModule }, { default: wasmUrl }] = await Promise.all([
    import('@neslinesli93/qpdf-wasm'),
    import('@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'),
  ]);
  const errors: string[] = [];
  const mod = (await createModule({
    locateFile: () => wasmUrl,
    noInitialRun: true,
    print: () => undefined,
    printErr: (line: string) => errors.push(line),
  } as never)) as unknown as QpdfModule;
  mod.FS.writeFile('/in.pdf', input);
  let code = 0;
  try {
    code = mod.callMain([...args, '/in.pdf', '/out.pdf']);
  } catch (err) {
    code = typeof (err as { status?: number }).status === 'number' ? (err as { status: number }).status : 2;
  }
  // Exit code 3 means "succeeded with warnings".
  if (code !== 0 && code !== 3) {
    const reason = errors.join(' ');
    if (/invalid password/i.test(reason)) throw new PasswordRequired(true);
    throw new Error(reason.replace(/\/in\.pdf:?/g, '').trim() || 'The PDF could not be processed');
  }
  return mod.FS.readFile('/out.pdf');
}

export interface Permissions {
  print: boolean;
  modify: boolean;
  copy: boolean;
  annotate: boolean;
  fillForms: boolean;
}

/** AES-256 encryption with separate open (user) and permissions (owner) passwords. */
export function protectPdf(bytes: Uint8Array, userPassword: string, ownerPassword: string, perms: Permissions): Promise<Uint8Array> {
  if (!userPassword && !ownerPassword) throw new Error('Enter at least one password');
  return qpdf(bytes, [
    '--encrypt',
    userPassword,
    ownerPassword || userPassword,
    '256',
    `--print=${perms.print ? 'full' : 'none'}`,
    `--modify=${perms.modify ? 'all' : perms.annotate ? 'annotate' : perms.fillForms ? 'form' : 'none'}`,
    `--extract=${perms.copy ? 'y' : 'n'}`,
    '--',
  ]);
}

export const unlockPdf = (bytes: Uint8Array, password: string) => qpdf(bytes, ['--decrypt', ...(password ? [`--password=${password}`] : [])]);
