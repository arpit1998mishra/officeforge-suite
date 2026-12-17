/**
 * OfficeForge Suite - client for the conversion engine
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Online this is the hosted FastAPI service; in the desktop app it is the local
 * sidecar on 127.0.0.1, so the same calls work without uploading anything.
 */
import { runtimeBridge } from './runtimeBridge';

export interface EngineHealth {
  version: string;
  libreoffice: boolean;
  tesseract: string | null;
  ocrLanguages: string[];
  qpdf: boolean;
  maxUploadMb: number | null;
}

export interface EngineFile {
  name: string;
  bytes: Uint8Array;
}

export interface EngineResult extends EngineFile {
  /** Short note from the engine, for example "3 tables extracted". */
  info: string;
}

const base = () => runtimeBridge.info.conversionEndpoint.replace(/\/$/, '');

let tokenPromise: Promise<string> | null = null;

/** The desktop shell creates a random token at launch; the engine rejects requests without it. */
function engineToken(): Promise<string> {
  if (runtimeBridge.info.shell !== 'tauri') return Promise.resolve('');
  tokenPromise ??= import('@tauri-apps/api/core').then(({ invoke }) => invoke<string>('engine_token')).catch(() => '');
  return tokenPromise;
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await engineToken();
  return token ? { 'X-OfficeForge-Token': token } : {};
}

/**
 * Whether this build has a conversion engine to talk to at all. The desktop app
 * always does (its local sidecar). The website only does when it was built with
 * VITE_API_URL pointing at a hosted engine; otherwise engine tools are desktop-only.
 */
export const engineConfigured = runtimeBridge.isDesktop || !!import.meta.env.VITE_API_URL || import.meta.env.DEV;

export async function engineHealth(signal?: AbortSignal): Promise<EngineHealth | null> {
  if (!engineConfigured) return null;
  try {
    const res = await fetch(`${base()}/health`, { signal, headers: await authHeaders() });
    return res.ok ? ((await res.json()) as EngineHealth) : null;
  } catch {
    return null;
  }
}

/** POST one or more files to an engine endpoint and return the produced file. */
export async function engineCall(path: string, files: EngineFile[], fields: Record<string, string> = {}, fileField = 'file'): Promise<EngineResult> {
  const form = new FormData();
  for (const f of files) {
    if (!runtimeBridge.fitsSizeLimit(f.bytes.length)) {
      throw new Error(`${f.name} is over the 100 MB limit for online conversion. The desktop app has no limit.`);
    }
    form.append(fileField, new Blob([f.bytes as BlobPart]), f.name);
  }
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (!engineConfigured) throw new Error('This needs the OfficeForge desktop app. Download it from the Download page.');

  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, { method: 'POST', body: form, headers: await authHeaders() });
  } catch {
    throw new Error('The conversion engine could not be reached. Check that it is running, then try again.');
  }
  if (!res.ok) {
    let detail = `The conversion engine returned an error (HTTP ${res.status})`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      /* keep the generic message */
    }
    throw new Error(detail);
  }
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const name = encoded ? decodeURIComponent(encoded) : files[0]?.name ?? 'result';
  const info = decodeURIComponent(res.headers.get('X-OfficeForge-Info') ?? '');
  return { name, bytes: new Uint8Array(await res.arrayBuffer()), info };
}
