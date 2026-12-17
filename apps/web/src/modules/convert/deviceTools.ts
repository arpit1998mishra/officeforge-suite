/**
 * OfficeForge Suite - conversions that run entirely on the device
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';
import { BRAND } from '@/config/brand';
import { zipFiles, type NamedBytes } from '@/lib/zip';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const stem = (name: string) => name.replace(/\.[^.]+$/, '');
const ext = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const encoder = new TextEncoder();

async function openPdf(file: NamedBytes) {
  try {
    return await pdfjs.getDocument({ data: file.bytes.slice() }).promise;
  } catch (err) {
    if ((err as { name?: string }).name === 'PasswordException') throw new Error(`${file.name} is password-protected. Unlock it in PDF Studio first.`);
    throw new Error(`${file.name} could not be read as a PDF`);
  }
}

/* ------------------------------------------------------------ images to PDF */

export interface ImagesToPdfOptions {
  pageSize: 'a4' | 'letter' | 'fit';
  orientation: 'auto' | 'portrait' | 'landscape';
  /** Points. */
  margin: number;
}

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** Decode any image the browser understands and re-encode it as PNG. */
async function toPng(file: NamedBytes, mime: string): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // SVG files may have no intrinsic size; give them a sensible one.
    const width = img.naturalWidth || 1600;
    const height = img.naturalHeight || 1200;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    throw new Error(`${file.name} could not be decoded as an image`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function imagesToPdf(files: NamedBytes[], o: ImagesToPdfOptions): Promise<NamedBytes> {
  const doc = await PDFDocument.create();
  for (const file of files) {
    const e = ext(file.name);
    const image =
      e === 'jpg' || e === 'jpeg'
        ? await doc.embedJpg(file.bytes)
        : e === 'png'
          ? await doc.embedPng(file.bytes)
          : await doc.embedPng(await toPng(file, e === 'svg' ? 'image/svg+xml' : `image/${e}`));
    // Treat image pixels as 96 dpi when the page should fit the image.
    const natural = { w: (image.width * 72) / 96, h: (image.height * 72) / 96 };
    let pw: number;
    let ph: number;
    if (o.pageSize === 'fit') {
      pw = natural.w + o.margin * 2;
      ph = natural.h + o.margin * 2;
    } else {
      const [a, b] = SIZES[o.pageSize];
      const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && image.width > image.height);
      [pw, ph] = landscape ? [b, a] : [a, b];
    }
    const page = doc.addPage([pw, ph]);
    const scale = Math.min((pw - o.margin * 2) / image.width, (ph - o.margin * 2) / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    page.drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  doc.setProducer(`${BRAND.name} - ${BRAND.author} (${BRAND.websiteLabel})`);
  return { name: `${stem(files[0].name)}${files.length > 1 ? ` and ${files.length - 1} more` : ''}.pdf`, bytes: await doc.save() };
}

/* ------------------------------------------------------------ PDF to images */

export async function pdfToImages(file: NamedBytes, format: 'png' | 'jpeg', dpi: number, onProgress: (done: number, total: number) => void): Promise<NamedBytes> {
  const pdf = await openPdf(file);
  const out: NamedBytes[] = [];
  const pad = String(pdf.numPages).length;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This page is too large to export at that resolution'))), `image/${format}`, 0.92));
    out.push({ name: `${stem(file.name)} - page ${String(n).padStart(pad, '0')}.${format === 'jpeg' ? 'jpg' : 'png'}`, bytes: new Uint8Array(await blob.arrayBuffer()) });
    onProgress(n, pdf.numPages);
  }
  return out.length === 1 ? out[0] : { name: `${stem(file.name)} - images.zip`, bytes: await zipFiles(out) };
}

/* ------------------------------------------------------- PDF to text / HTML */

/** Text of each page, with runs grouped into lines by their vertical position. */
export async function pageLines(file: NamedBytes): Promise<string[][]> {
  const pdf = await openPdf(file);
  const pages: string[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push({ x: item.transform[4], s: item.str });
    }
    pages.push(
      [...rows.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, runs]) => runs.sort((a, b) => a.x - b.x).map((r) => r.s).join(' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    );
  }
  return pages;
}

export async function pdfToText(file: NamedBytes): Promise<NamedBytes> {
  const pages = await pageLines(file);
  if (pages.every((p) => p.length === 0)) throw new Error('This PDF has no text layer. It is probably a scan: use OCR instead.');
  return { name: `${stem(file.name)}.txt`, bytes: encoder.encode(pages.map((p) => p.join('\n')).join('\n\n\f')) };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function pdfToHtml(file: NamedBytes): Promise<NamedBytes> {
  const pages = await pageLines(file);
  if (pages.every((p) => p.length === 0)) throw new Error('This PDF has no text layer. It is probably a scan: use OCR instead.');
  const body = pages
    .map((lines, i) => `<section id="page-${i + 1}">\n<h2>Page ${i + 1}</h2>\n${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n')}\n</section>`)
    .join('\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(stem(file.name))}</title>
<meta name="generator" content="${BRAND.name} by ${BRAND.author} - ${BRAND.website}">
<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.5}h2{font-size:.9rem;color:#6f6a60;border-top:1px solid #d9d6cf;padding-top:1rem}</style></head>
<body><h1>${escapeHtml(stem(file.name))}</h1>
${body}
</body></html>`;
  return { name: `${stem(file.name)}.html`, bytes: encoder.encode(html) };
}

/* -------------------------------------------------------------- compare PDFs */

export interface PageDiff {
  page: number;
  status: 'same' | 'changed' | 'added' | 'removed';
  removed: string[];
  added: string[];
}

/** Longest-common-subsequence diff of two lists of lines. */
function diffLines(a: string[], b: string[]): { removed: string[]; added: string[] } {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  removed.push(...a.slice(i));
  added.push(...b.slice(j));
  return { removed, added };
}

export async function comparePdfs(original: NamedBytes, revised: NamedBytes): Promise<PageDiff[]> {
  const [a, b] = await Promise.all([pageLines(original), pageLines(revised)]);
  const out: PageDiff[] = [];
  for (let p = 0; p < Math.max(a.length, b.length); p++) {
    if (p >= a.length) out.push({ page: p + 1, status: 'added', removed: [], added: b[p] });
    else if (p >= b.length) out.push({ page: p + 1, status: 'removed', removed: a[p], added: [] });
    else {
      const d = diffLines(a[p], b[p]);
      out.push({ page: p + 1, status: d.removed.length || d.added.length ? 'changed' : 'same', ...d });
    }
  }
  return out;
}

/** Render one page of a PDF to a data URL, for side-by-side previews. */
export async function pagePreview(file: NamedBytes, pageNumber: number, width = 420): Promise<string | null> {
  const pdf = await openPdf(file);
  if (pageNumber > pdf.numPages) return null;
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
  return canvas.toDataURL('image/jpeg', 0.8);
}
