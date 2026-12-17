/**
 * OfficeForge Suite - annotation canvas for one PDF page (Fabric.js)
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Canvas, Ellipse, FabricImage, FabricObject, FabricText, Group, IText, Line, Path, PencilBrush, Rect, Textbox, type TPointerEventInfo } from 'fabric';
import { FABRIC_PROPS, renderPage, textRuns, type NewField, type PageModel, type Source, type TextHit, type ViewSize } from './engine';

// Fabric 7 positions objects by their centre unless told otherwise.
FabricObject.ownDefaults.originX = 'left';
FabricObject.ownDefaults.originY = 'top';

export type Tool =
  | 'select' | 'editText' | 'text' | 'highlight' | 'underline' | 'strike' | 'squiggly' | 'note' | 'callout'
  | 'pen' | 'eraser' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'measure' | 'redact' | 'whiteout' | 'field';

/** Tools that stay active after one use. */
const STICKY: Tool[] = ['pen', 'eraser', 'highlight', 'underline', 'strike', 'squiggly', 'redact', 'editText'];

export interface Style {
  color: string;
  strokeWidth: number;
  fontSize: number;
  fontFamily: string;
}

export interface LayerHandle {
  addImage(dataUrl: string, maxWidth?: number): Promise<void>;
  addStamp(text: string, color: string): void;
  deleteSelected(): void;
  undo(): void;
  redo(): void;
  /** Apply the current style to the selected objects. */
  restyle(style: Partial<Style>): void;
}

interface Props {
  page: PageModel;
  sources: Map<number, Source>;
  zoom: number;
  tool: Tool;
  style: Style;
  pendingField: NewField | null;
  onChange(overlay: object | null): void;
  onToolDone(): void;
  onSize(size: ViewSize): void;
}

const tag = (obj: FabricObject, props: Record<string, unknown>) => Object.assign(obj, props);
const mm = (pt: number) => (pt * 25.4) / 72;

function squigglyPath(x1: number, x2: number, y: number): string {
  let d = `M ${x1} ${y}`;
  const step = 3;
  for (let x = x1, up = true; x < x2; x += step, up = !up) d += ` Q ${x + step / 2} ${y + (up ? -2 : 2)} ${Math.min(x + step, x2)} ${y}`;
  return d;
}

function arrowHead(x1: number, y1: number, x2: number, y2: number, size: number): string {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (da: number) => `${x2 - size * Math.cos(a + da)} ${y2 - size * Math.sin(a + da)}`;
  return `M ${x1} ${y1} L ${x2} ${y2} M ${p(0.45)} L ${x2} ${y2} L ${p(-0.45)}`;
}

export const AnnotationLayer = forwardRef<LayerHandle, Props>(function AnnotationLayer(
  { page, sources, zoom, tool, style, pendingField, onChange, onToolDone, onSize },
  ref,
) {
  const pdfCanvas = useRef<HTMLCanvasElement>(null);
  const fabricEl = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const live = useRef({ tool, style, pendingField, onChange, onToolDone, page });
  live.current = { tool, style, pendingField, onChange, onToolDone, page };
  const history = useRef<{ stack: string[]; at: number; muted: boolean }>({ stack: [], at: -1, muted: false });
  const runs = useRef<TextHit[] | null>(null);

  const snapshot = () => {
    const canvas = canvasRef.current;
    const h = history.current;
    if (!canvas || h.muted) return;
    const json = canvas.toObject(FABRIC_PROPS);
    const text = JSON.stringify(json);
    if (h.stack[h.at] === text) return;
    h.stack = [...h.stack.slice(0, h.at + 1), text].slice(-60);
    h.at = h.stack.length - 1;
    live.current.onChange(json.objects.length ? json : null);
  };

  const restore = async (text: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const h = history.current;
    h.muted = true;
    await canvas.loadFromJSON(text);
    canvas.renderAll();
    h.muted = false;
    const json = JSON.parse(text);
    live.current.onChange(json.objects?.length ? json : null);
  };

  /* ------------------------------------------------------ create the canvas */
  useEffect(() => {
    const canvas = new Canvas(fabricEl.current!, { preserveObjectStacking: true, uniformScaling: false });
    canvasRef.current = canvas;
    let start: { x: number; y: number } | null = null;
    let draft: FabricObject | null = null;

    const finish = (obj: FabricObject | null, keepTool = false) => {
      if (obj) {
        canvas.setActiveObject(obj);
        obj.setCoords();
      }
      canvas.requestRenderAll();
      snapshot();
      if (!keepTool && !STICKY.includes(live.current.tool)) live.current.onToolDone();
    };

    const onDown = async (opt: TPointerEventInfo) => {
      const { tool: t, style: s } = live.current;
      if (t === 'select' || t === 'pen') return;
      const p = opt.scenePoint;

      if (t === 'eraser') {
        if (opt.target) {
          canvas.remove(opt.target);
          finish(null, true);
        }
        return;
      }
      if (t === 'text' || t === 'note' || t === 'callout') {
        const box = new Textbox(t === 'note' ? 'Note' : 'Text', {
          left: p.x, top: p.y, width: t === 'text' ? 180 : 150, fontSize: t === 'text' ? s.fontSize : 11,
          fontFamily: s.fontFamily, fill: t === 'text' ? s.color : '#1a1917',
          ...(t === 'note' ? { backgroundColor: '#fff3b0', padding: 6 } : {}),
          ...(t === 'callout' ? { backgroundColor: '#ffffff', stroke: undefined, padding: 6 } : {}),
        });
        if (t === 'callout') {
          const pointer = new Path(arrowHead(p.x + 20, p.y, p.x - 40, p.y - 40, 8), { stroke: s.color, strokeWidth: 1.5, fill: '' });
          const frame = new Rect({ left: p.x - 6, top: p.y - 6, width: 162, height: 30, fill: '#ffffff', stroke: s.color, strokeWidth: 1.5 });
          canvas.add(pointer, frame);
        }
        canvas.add(box);
        canvas.setActiveObject(box);
        box.enterEditing();
        box.selectAll();
        finish(box);
        return;
      }
      if (t === 'editText') {
        runs.current ??= await textRuns(live.current.page, sources);
        const hit = runs.current.find((r) => p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top - 1 && p.y <= r.top + r.height * 1.25);
        if (!hit) return;
        const cover = new Rect({ left: hit.left - 1, top: hit.top - 1, width: hit.width + 2, height: hit.height * 1.3 + 2, fill: '#ffffff', selectable: false, evented: false });
        tag(cover, { ofKind: 'whiteout' });
        const text = new IText(hit.text, { left: hit.left, top: hit.top, fontSize: hit.height, fontFamily: hit.fontFamily, fill: '#000000' });
        canvas.add(cover, text);
        canvas.setActiveObject(text);
        text.enterEditing();
        text.selectAll();
        finish(text, true);
        return;
      }

      // Everything else is drawn by dragging.
      start = { x: p.x, y: p.y };
      const common = { left: p.x, top: p.y, width: 0, height: 0 };
      if (t === 'rect') draft = new Rect({ ...common, fill: '', stroke: s.color, strokeWidth: s.strokeWidth });
      else if (t === 'ellipse') draft = new Ellipse({ left: p.x, top: p.y, rx: 0, ry: 0, fill: '', stroke: s.color, strokeWidth: s.strokeWidth });
      else if (t === 'line' || t === 'measure') draft = new Line([p.x, p.y, p.x, p.y], { stroke: s.color, strokeWidth: s.strokeWidth });
      else if (t === 'arrow') draft = new Path(arrowHead(p.x, p.y, p.x, p.y, 10), { stroke: s.color, strokeWidth: s.strokeWidth, fill: '' });
      else if (t === 'highlight') draft = new Rect({ ...common, fill: '#ffe600', opacity: 0.4, globalCompositeOperation: 'multiply' });
      else if (t === 'redact') draft = tag(new Rect({ ...common, fill: '#000000' }), { ofKind: 'redact' });
      else if (t === 'whiteout') draft = tag(new Rect({ ...common, fill: '#ffffff' }), { ofKind: 'whiteout' });
      else if (t === 'field') draft = new Rect({ ...common, fill: 'rgba(37,99,235,0.12)', stroke: '#2563eb', strokeDashArray: [4, 3], strokeWidth: 1 });
      else if (t === 'underline' || t === 'strike' || t === 'squiggly') draft = new Rect({ ...common, fill: 'rgba(226,58,6,0.08)', stroke: '#e23a06', strokeDashArray: [3, 3], strokeWidth: 0.5 });
      if (draft) canvas.add(draft);
    };

    const onMove = (opt: TPointerEventInfo) => {
      if (!start || !draft) return;
      const { tool: t, style: s } = live.current;
      const p = opt.scenePoint;
      if (draft instanceof Line) draft.set({ x2: p.x, y2: p.y });
      else if (draft instanceof Ellipse) draft.set({ left: Math.min(start.x, p.x), top: Math.min(start.y, p.y), rx: Math.abs(p.x - start.x) / 2, ry: Math.abs(p.y - start.y) / 2 });
      else if (t === 'arrow') {
        canvas.remove(draft);
        draft = new Path(arrowHead(start.x, start.y, p.x, p.y, 10), { stroke: s.color, strokeWidth: s.strokeWidth, fill: '' });
        canvas.add(draft);
      } else draft.set({ left: Math.min(start.x, p.x), top: Math.min(start.y, p.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) });
      draft.setCoords();
      canvas.requestRenderAll();
    };

    const onUp = (opt: TPointerEventInfo) => {
      if (!start || !draft) return;
      const { tool: t, style: s, pendingField: field } = live.current;
      const p = opt.scenePoint;
      const from = start;
      let result: FabricObject | null = draft;
      const tiny = Math.hypot(p.x - from.x, p.y - from.y) < 4;
      start = null;

      if (tiny) {
        canvas.remove(draft);
        result = null;
      } else if (t === 'underline' || t === 'strike' || t === 'squiggly') {
        canvas.remove(draft);
        const x1 = Math.min(from.x, p.x);
        const x2 = Math.max(from.x, p.x);
        const top = Math.min(from.y, p.y);
        const bottom = Math.max(from.y, p.y);
        const y = t === 'strike' ? (top + bottom) / 2 : bottom;
        result = t === 'squiggly'
          ? new Path(squigglyPath(x1, x2, y), { stroke: s.color, strokeWidth: 1, fill: '' })
          : new Line([x1, y, x2, y], { stroke: s.color, strokeWidth: 1.2 });
        canvas.add(result);
      } else if (t === 'measure') {
        canvas.remove(draft);
        const length = Math.hypot(p.x - from.x, p.y - from.y);
        const line = new Line([from.x, from.y, p.x, p.y], { stroke: s.color, strokeWidth: 1, strokeDashArray: [5, 3] });
        const label = new FabricText(`${mm(length).toFixed(1)} mm  ·  ${(length / 72).toFixed(2)} in`, {
          left: (from.x + p.x) / 2 + 4, top: (from.y + p.y) / 2 - 14, fontSize: 9, fontFamily: 'Helvetica', fill: s.color, backgroundColor: '#ffffff',
        });
        result = new Group([line, label]);
        canvas.add(result);
      } else if (t === 'field' && field) {
        tag(draft, { ofField: field });
      }
      draft = null;
      finish(result);
    };

    canvas.on('mouse:down', (o) => void onDown(o));
    canvas.on('mouse:move', onMove);
    canvas.on('mouse:up', onUp);
    canvas.on('object:modified', snapshot);
    canvas.on('path:created', snapshot);
    canvas.on('text:editing:exited', snapshot);

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable=true]')) return;
      const active = canvas.getActiveObject();
      if (active instanceof IText && active.isEditing) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const objs = canvas.getActiveObjects();
        if (objs.length) {
          e.preventDefault();
          objs.forEach((o) => canvas.remove(o));
          canvas.discardActiveObject();
          canvas.requestRenderAll();
          snapshot();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      canvasRef.current = null;
      void canvas.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --------------------------------------------- load a page, or change zoom */
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas || !pdfCanvas.current) return;
    runs.current = null;
    (async () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      // Render off-screen, then copy: two overlapping renders must never share a canvas.
      const off = document.createElement('canvas');
      const size = await renderPage(page, sources, off, zoom * dpr);
      if (cancelled || !pdfCanvas.current) return;
      pdfCanvas.current.width = off.width;
      pdfCanvas.current.height = off.height;
      pdfCanvas.current.getContext('2d')!.drawImage(off, 0, 0);
      pdfCanvas.current!.style.width = `${size.width * zoom}px`;
      pdfCanvas.current!.style.height = `${size.height * zoom}px`;
      canvas.setDimensions({ width: size.width * zoom, height: size.height * zoom });
      canvas.setZoom(zoom);
      const h = history.current;
      h.muted = true;
      await canvas.loadFromJSON(page.overlay ?? { objects: [] });
      if (cancelled) return;
      canvas.renderAll();
      h.muted = false;
      h.stack = [JSON.stringify(canvas.toObject(FABRIC_PROPS))];
      h.at = 0;
      onSize(size);
    })();
    return () => {
      cancelled = true;
    };
    // The overlay is read once per page; later edits live in the canvas itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id, page.rotation, zoom, sources]);

  /* ------------------------------------------------------- tool mode changes */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const selecting = tool === 'select';
    canvas.isDrawingMode = tool === 'pen';
    if (tool === 'pen') {
      const brush = new PencilBrush(canvas);
      brush.color = style.color;
      brush.width = style.strokeWidth;
      canvas.freeDrawingBrush = brush;
    }
    canvas.selection = selecting;
    canvas.skipTargetFind = !selecting && tool !== 'eraser';
    canvas.defaultCursor = selecting ? 'default' : tool === 'eraser' ? 'not-allowed' : tool === 'editText' ? 'text' : 'crosshair';
    canvas.hoverCursor = tool === 'eraser' ? 'not-allowed' : 'move';
    if (!selecting) canvas.discardActiveObject();
    canvas.requestRenderAll();
  }, [tool, style.color, style.strokeWidth]);

  useImperativeHandle(ref, () => ({
    async addImage(dataUrl, maxWidth = 220) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const img = await FabricImage.fromURL(dataUrl);
      const scale = Math.min(1, maxWidth / (img.width || maxWidth));
      img.set({ left: 180, top: 360, scaleX: scale, scaleY: scale });
      canvas.add(img);
      canvas.setActiveObject(img);
      canvas.requestRenderAll();
      snapshot();
    },
    addStamp(text, color) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const label = new FabricText(text, { fontSize: 20, fontWeight: 'bold', fontFamily: 'Helvetica', fill: color, left: 12, top: 8 });
      const frame = new Rect({ left: 0, top: 0, width: (label.width ?? 100) + 24, height: (label.height ?? 24) + 16, rx: 5, ry: 5, fill: '', stroke: color, strokeWidth: 2.5 });
      const stamp = new Group([frame, label], { left: 330, top: 110, angle: -10, opacity: 0.85 });
      canvas.add(stamp);
      canvas.setActiveObject(stamp);
      canvas.requestRenderAll();
      snapshot();
    },
    deleteSelected() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.getActiveObjects().forEach((o) => canvas.remove(o));
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      snapshot();
    },
    undo() {
      const h = history.current;
      if (h.at > 0) void restore(h.stack[--h.at]);
    },
    redo() {
      const h = history.current;
      if (h.at < h.stack.length - 1) void restore(h.stack[++h.at]);
    },
    restyle(next) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      for (const o of canvas.getActiveObjects()) {
        const textual = o instanceof IText || o instanceof Textbox || o instanceof FabricText;
        if (next.color) o.set(textual ? { fill: next.color } : o.fill && o.fill !== '' && !o.stroke ? { fill: next.color } : { stroke: next.color });
        if (next.strokeWidth && !textual && o.stroke) o.set({ strokeWidth: next.strokeWidth });
        if (textual && next.fontSize) o.set({ fontSize: next.fontSize });
        if (textual && next.fontFamily) o.set({ fontFamily: next.fontFamily });
      }
      canvas.requestRenderAll();
      snapshot();
    },
  }));

  return (
    <div className="relative inline-block bg-white shadow-xl">
      <canvas ref={pdfCanvas} className="block" />
      <div className="absolute inset-0">
        <canvas ref={fabricEl} />
      </div>
    </div>
  );
});
