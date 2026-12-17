/**
 * OfficeForge Suite - runtimeBridge
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * One API for everything that differs between the two runtimes:
 *
 *   Browser Mode  - runs in any browser tab. Files come from <input type="file">
 *                   and drag-and-drop, saves use the File System Access API with a
 *                   download fallback, heavy conversions go to the FastAPI service.
 *   Desktop Mode  - runs inside the Tauri v2 shell (Electron is supported as a
 *                   fallback through a `window.electronAPI` preload). Files come
 *                   from native dialogs, are read straight from disk, and heavy
 *                   conversions go to the local sidecar. Nothing is uploaded.
 *
 * UI code never checks for Tauri itself; it calls this module.
 */

export type RuntimeMode = 'browser' | 'desktop';
export type DesktopShell = 'tauri' | 'electron' | null;

export interface FileFilter {
  name: string;
  /** Extensions without the dot, e.g. ['xlsx', 'csv'] */
  extensions: string[];
}

export interface OpenOptions {
  multiple?: boolean;
  filters?: FileFilter[];
}

/** A file handed to the app, wherever it came from. Bytes are read lazily. */
export interface PickedFile {
  name: string;
  size: number;
  /** MIME type when the runtime knows it, otherwise an empty string. */
  type: string;
  /** Absolute path on disk. Only set in Desktop Mode. */
  path: string | null;
  bytes(): Promise<Uint8Array>;
}

export interface SaveResult {
  saved: boolean;
  /** Where the file went: an absolute path on desktop, the file name in a browser. */
  location: string | null;
}

export interface RuntimeCapabilities {
  nativeDialogs: boolean;
  /** Pick a whole folder and queue every file in it. */
  batchFolders: boolean;
  /** Heavy conversions run on this machine instead of a server. */
  localProcessing: boolean;
  /** Works with no network connection. */
  offline: boolean;
  autoUpdate: boolean;
  /** Upload limit for server-side conversions. null means unlimited. */
  maxFileSizeBytes: number | null;
}

export interface RuntimeInfo {
  mode: RuntimeMode;
  shell: DesktopShell;
  capabilities: RuntimeCapabilities;
  /** Base URL of the conversion engine (remote API online, sidecar on desktop). */
  conversionEndpoint: string;
}

/** Contract an Electron preload script must expose if Electron is used instead of Tauri. */
export interface ElectronBridge {
  openFiles(options: OpenOptions): Promise<{ path: string; name: string; size: number }[]>;
  readFile(path: string): Promise<Uint8Array>;
  saveFile(defaultName: string, data: Uint8Array, filters?: FileFilter[]): Promise<string | null>;
  pickFolder(): Promise<{ path: string; name: string; size: number }[] | null>;
  openExternal(url: string): Promise<void>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
    electronAPI?: ElectronBridge;
  }
}

const BROWSER_UPLOAD_LIMIT = 100 * 1024 * 1024; // 100 MB per file for server conversions
const SIDECAR_ENDPOINT = 'http://127.0.0.1:47600';

function detectShell(): DesktopShell {
  if (typeof window === 'undefined') return null;
  if ('__TAURI_INTERNALS__' in window) return 'tauri';
  if (window.electronAPI) return 'electron';
  return null;
}

const shell = detectShell();
const mode: RuntimeMode = shell ? 'desktop' : 'browser';

const info: RuntimeInfo = {
  mode,
  shell,
  capabilities: {
    nativeDialogs: mode === 'desktop',
    batchFolders: mode === 'desktop',
    localProcessing: mode === 'desktop',
    offline: mode === 'desktop',
    autoUpdate: shell === 'tauri',
    maxFileSizeBytes: mode === 'desktop' ? null : BROWSER_UPLOAD_LIMIT,
  },
  conversionEndpoint:
    mode === 'desktop' ? SIDECAR_ENDPOINT : (import.meta.env.VITE_API_URL as string | undefined) ?? '/api',
};

/* ------------------------------------------------------------------ helpers */

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Wrap a browser File (from an input or a drop) as a PickedFile. */
export function fromBrowserFile(file: File): PickedFile {
  return {
    name: file.name,
    size: file.size,
    type: file.type,
    path: null,
    bytes: async () => new Uint8Array(await file.arrayBuffer()),
  };
}

async function fromTauriPath(path: string): Promise<PickedFile> {
  const fs = await import('@tauri-apps/plugin-fs');
  const meta = await fs.stat(path);
  return {
    name: baseName(path),
    size: meta.size,
    type: '',
    path,
    bytes: () => fs.readFile(path),
  };
}

function fromElectronEntry(entry: { path: string; name: string; size: number }): PickedFile {
  return {
    name: entry.name,
    size: entry.size,
    type: '',
    path: entry.path,
    bytes: () => window.electronAPI!.readFile(entry.path),
  };
}

function browserPick(options: OpenOptions): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options.multiple ?? false;
    const exts = options.filters?.flatMap((f) => f.extensions) ?? [];
    if (exts.length) input.accept = exts.map((e) => `.${e}`).join(',');
    input.style.display = 'none';
    const finish = (files: PickedFile[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? []).map(fromBrowserFile)));
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

function browserDownload(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type SavePicker = (options: {
  suggestedName: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

/* ---------------------------------------------------------------- public API */

export const runtimeBridge = {
  info,
  isDesktop: mode === 'desktop',
  isBrowser: mode === 'browser',

  /** Ask the user for one or more files. Resolves to [] if they cancel. */
  async openFiles(options: OpenOptions = {}): Promise<PickedFile[]> {
    if (shell === 'tauri') {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const picked = await open({ multiple: options.multiple ?? false, filters: options.filters });
      if (!picked) return [];
      const paths = Array.isArray(picked) ? picked : [picked];
      return Promise.all(paths.map(fromTauriPath));
    }
    if (shell === 'electron') {
      return (await window.electronAPI!.openFiles(options)).map(fromElectronEntry);
    }
    return browserPick(options);
  },

  /** Save bytes under a name the user confirms. */
  async saveFile(defaultName: string, data: Uint8Array | Blob, filters?: FileFilter[]): Promise<SaveResult> {
    const toBytes = async () => (data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);

    if (shell === 'tauri') {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const path = await save({ defaultPath: defaultName, filters });
      if (!path) return { saved: false, location: null };
      const fs = await import('@tauri-apps/plugin-fs');
      await fs.writeFile(path, await toBytes());
      return { saved: true, location: path };
    }
    if (shell === 'electron') {
      const path = await window.electronAPI!.saveFile(defaultName, await toBytes(), filters);
      return { saved: path !== null, location: path };
    }

    const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
    const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: defaultName,
          types: filters?.map((f) => ({
            description: f.name,
            accept: { 'application/octet-stream': f.extensions.map((e) => `.${e}`) },
          })),
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return { saved: true, location: handle.name };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return { saved: false, location: null };
        // Any other failure (permissions, unsupported context) falls through to a download.
      }
    }
    browserDownload(defaultName, blob);
    return { saved: true, location: defaultName };
  },

  /**
   * Pick a folder and return every file directly inside it (Desktop Mode only).
   * Resolves to null if the user cancels or the runtime has no folder access.
   */
  async pickFolder(): Promise<{ path: string; files: PickedFile[] } | null> {
    if (shell === 'tauri') {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dir = await open({ directory: true, multiple: false, recursive: true });
      if (!dir || Array.isArray(dir)) return null;
      const fs = await import('@tauri-apps/plugin-fs');
      const { join } = await import('@tauri-apps/api/path');
      const entries = (await fs.readDir(dir)).filter((e) => e.isFile);
      const files = await Promise.all(entries.map(async (e) => fromTauriPath(await join(dir, e.name))));
      return { path: dir, files };
    }
    if (shell === 'electron') {
      const entries = await window.electronAPI!.pickFolder();
      if (!entries || entries.length === 0) return null;
      const first = entries[0].path;
      const path = first.slice(0, first.length - entries[0].name.length - 1);
      return { path, files: entries.map(fromElectronEntry) };
    }
    return null;
  },

  /** Open a link in the user's default browser (a new tab when already in one). */
  async openExternal(url: string): Promise<void> {
    if (shell === 'tauri') {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } else if (shell === 'electron') {
      await window.electronAPI!.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },

  /**
   * Look for a newer desktop build (Tauri only). Resolves to the new version
   * number after it has been downloaded and installed, or null if up to date.
   * The app restarts to finish the update.
   */
  async installUpdate(onProgress?: (text: string) => void): Promise<string | null> {
    if (shell !== 'tauri') return null;
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return null;
    onProgress?.(`Downloading version ${update.version}`);
    await update.downloadAndInstall();
    onProgress?.('Restarting');
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
    return update.version;
  },

  /** Whether a file is small enough for the active conversion engine. */
  fitsSizeLimit(size: number): boolean {
    const limit = info.capabilities.maxFileSizeBytes;
    return limit === null || size <= limit;
  },
};

export type RuntimeBridge = typeof runtimeBridge;
