/**
 * OfficeForge Suite - OS-aware desktop download portal (/download)
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleAlert, Copy, Download as DownloadIcon, ExternalLink, Hash, LoaderCircle, ShieldCheck, X } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { ModeComparison } from '@/components/ModeComparison';
import { SiteLayout } from '@/components/common';
import { detectPlatform, type Platform } from '@/lib/detectOS';
import { formatBytes, formatDate } from '@/lib/format';
import {
  isPublished,
  loadReleases,
  pickAlternates,
  pickPrimary,
  sha256Hex,
  type ReleaseAsset,
  type ReleaseManifest,
} from '@/services/releases';
import { fromBrowserFile, runtimeBridge, type PickedFile } from '@/services/runtimeBridge';

const OS_NAME: Record<ReleaseAsset['os'], string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
const ARCH_NAME: Record<ReleaseAsset['arch'], string> = { x64: '64-bit (x64)', arm64: 'ARM64' };

function archLabel(a: ReleaseAsset) {
  if (a.os === 'macos') return a.arch === 'arm64' ? 'Apple Silicon' : 'Intel';
  return ARCH_NAME[a.arch];
}

function primaryText(a: ReleaseAsset) {
  if (a.os === 'macos') return `Download for macOS ${archLabel(a)} (.${a.format})`;
  if (a.os === 'windows') return `Download for Windows 64-bit (.${a.format})`;
  return `Download for Linux 64-bit (.${a.format})`;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost !p-1.5"
      aria-label="Copy checksum"
      title="Copy checksum"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

function DownloadLink({ asset, className, children }: { asset: ReleaseAsset; className: string; children: React.ReactNode }) {
  if (!isPublished(asset)) {
    return (
      <button type="button" className={className} disabled title="This installer has not been published yet">
        {children}
      </button>
    );
  }
  return (
    <a href={asset.url} className={className} download>
      {children}
    </a>
  );
}

/* -------------------------------------------------------- checksum verifier */

type VerifyState =
  | { status: 'idle' }
  | { status: 'hashing'; name: string }
  | { status: 'done'; name: string; size: number; hash: string; match: ReleaseAsset | null }
  | { status: 'error'; message: string };

function ChecksumVerifier({ manifest }: { manifest: ReleaseManifest }) {
  const [state, setState] = useState<VerifyState>({ status: 'idle' });
  const [over, setOver] = useState(false);

  const verify = async (file: PickedFile) => {
    setState({ status: 'hashing', name: file.name });
    try {
      const bytes = await file.bytes();
      const hash = await sha256Hex(bytes.buffer as ArrayBuffer);
      const match = manifest.assets.find((a) => a.sha256?.toLowerCase() === hash) ?? null;
      setState({ status: 'done', name: file.name, size: file.size, hash, match });
    } catch (err) {
      setState({ status: 'error', message: err instanceof Error ? err.message : 'The file could not be read' });
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void verify(fromBrowserFile(f));
  };

  const browse = async () => {
    const [file] = await runtimeBridge.openFiles();
    if (file) void verify(file);
  };

  const anyPublished = manifest.assets.some(isPublished);

  return (
    <div className="card p-6">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="h-5 w-5 text-ember-600 dark:text-ember-400" />
        <h3 className="text-lg font-bold">Verify your download</h3>
      </div>
      <p className="muted mt-1.5 text-sm">
        Drop the installer here to compute its SHA-256 on this device and compare it with the published
        checksum. The file is not uploaded.
      </p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`mt-4 rounded-lg border-2 border-dashed p-5 text-center text-sm transition-colors ${
          over ? 'border-ember-500 bg-ember-500/8' : 'border-ink-300 dark:border-ink-700'
        }`}
      >
        <Hash className="muted mx-auto h-6 w-6" />
        <p className="mt-2">
          Drop an installer, or{' '}
          <button type="button" onClick={browse} className="cursor-pointer font-semibold text-ember-700 underline dark:text-ember-400">
            choose a file
          </button>
        </p>
      </div>

      <div className="mt-4 text-sm" aria-live="polite">
        {state.status === 'hashing' && (
          <p className="flex items-center gap-2">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Computing SHA-256 for {state.name}
          </p>
        )}
        {state.status === 'error' && (
          <p className="flex items-center gap-2 text-red-700 dark:text-red-400">
            <X className="h-4 w-4" /> {state.message}
          </p>
        )}
        {state.status === 'done' && (
          <div className="space-y-2">
            <p className="font-medium">
              {state.name} <span className="muted font-normal">· {formatBytes(state.size)}</span>
            </p>
            <div className="flex items-center gap-1 rounded-md bg-ink-100 px-3 py-2 dark:bg-ink-800">
              <code className="min-w-0 flex-1 font-mono text-xs break-all">{state.hash}</code>
              <CopyButton value={state.hash} />
            </div>
            {state.match ? (
              <p className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="h-4 w-4" /> Matches {state.match.fileName} (v{manifest.version})
              </p>
            ) : anyPublished ? (
              <p className="flex items-center gap-2 font-medium text-red-700 dark:text-red-400">
                <X className="h-4 w-4" /> Does not match any installer in v{manifest.version}. Download it again from this page.
              </p>
            ) : (
              <p className="muted flex items-center gap-2">
                <CircleAlert className="h-4 w-4" /> No checksums are published yet, so there is nothing to compare against.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- page */

export default function DownloadPage() {
  const [manifest, setManifest] = useState<ReleaseManifest | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    loadReleases(ctrl.signal)
      .then(setManifest)
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Could not load releases');
      });
    void detectPlatform().then(setPlatform);
    return () => ctrl.abort();
  }, []);

  const picked = manifest && platform ? pickPrimary(manifest, platform) : null;
  // Never offer an installer built for a different processor (for example Apple Silicon to an Intel Mac).
  const wrongChip = !!picked && !!platform && platform.archConfident && picked.arch !== platform.arch && !(platform.os === 'windows' && picked.arch === 'x64');
  const primary = wrongChip ? null : picked;
  const alternates = manifest && primary ? pickAlternates(manifest, primary) : [];
  const pending = manifest ? manifest.assets.filter((a) => !isPublished(a)).length : 0;

  return (
    <SiteLayout>
      <section className="border-b border-ink-200 dark:border-ink-800">
        <div className="mx-auto max-w-6xl px-5 py-14">
          <p className="eyebrow">Desktop app</p>
          <h1 className="mt-3 text-4xl font-bold sm:text-5xl">Download {BRAND.name}</h1>
          <p className="muted mt-4 max-w-2xl text-lg">
            The full workspace as a native app for Windows, macOS and Linux. It works offline and keeps every
            file on your computer.
          </p>

          {error && (
            <div className="mt-8 flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <CircleAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" />
              <div>
                <p className="font-semibold">{error}</p>
                <p className="mt-1">Reload the page to try again.</p>
              </div>
            </div>
          )}

          {!error && (!manifest || !platform) && (
            <p className="muted mt-8 flex items-center gap-2 text-sm">
              <LoaderCircle className="h-4 w-4 animate-spin" /> Detecting your system
            </p>
          )}

          {manifest && platform && (
            <div className="card mt-8 p-6 sm:p-8">
              {runtimeBridge.isDesktop && (
                <p className="mb-4 rounded-md bg-ink-100 px-3 py-2 text-sm dark:bg-ink-800">
                  You are running the desktop app (v{BRAND.version}). It updates itself when a new version is published.
                </p>
              )}
              {primary ? (
                <>
                  <p className="text-sm">
                    <span className="muted">Detected:</span> <span className="font-semibold">{platform.label}</span>
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <DownloadLink asset={primary} className="btn-primary !px-7 !py-3.5 !text-base">
                      <DownloadIcon className="h-5 w-5" /> {primaryText(primary)}
                    </DownloadLink>
                    <div className="text-sm">
                      <div className="font-mono">
                        v{manifest.version}
                        {primary.size !== null && ` · ${formatBytes(primary.size)}`}
                      </div>
                      {manifest.publishedAt && <div className="muted">Released {formatDate(manifest.publishedAt)}</div>}
                    </div>
                  </div>
                  {!isPublished(primary) && (
                    <p className="muted mt-3 flex items-center gap-2 text-sm">
                      <CircleAlert className="h-4 w-4 shrink-0" />
                      This installer has not been published yet. Use the online workspace in the meantime.
                    </p>
                  )}
                  {platform.os === 'macos' && !platform.archConfident && (
                    <p className="muted mt-3 text-sm">
                      Your browser hides the processor type. This installer is for Macs with Apple Silicon (late 2020
                      onward). On an older Intel Mac, use the online workspace instead.
                    </p>
                  )}
                  {platform.os === 'linux' && platform.arch === 'arm64' && (
                    <p className="muted mt-3 text-sm">Linux builds are x64 only for now.</p>
                  )}
                  {alternates.length > 0 && (
                    <p className="mt-4 text-sm">
                      <span className="muted">Also for {OS_NAME[primary.os]}: </span>
                      {alternates.map((a, i) => (
                        <span key={a.id}>
                          {i > 0 && <span className="muted"> · </span>}
                          {isPublished(a) ? (
                            <a href={a.url} download className="font-medium text-ember-700 underline dark:text-ember-400">
                              {archLabel(a)} .{a.format}
                            </a>
                          ) : (
                            <span className="muted">
                              {archLabel(a)} .{a.format}
                            </span>
                          )}
                        </span>
                      ))}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold">
                    {`The desktop app is not available for ${platform.label}`}
                  </p>
                  <p className="muted mt-1.5 text-sm">
                    The online workspace runs in your browser on this device. Desktop installers are listed below.
                  </p>
                  <Link to="/app" className="btn-primary mt-5">
                    Use online free
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {manifest && (
        <>
          <section className="mx-auto max-w-6xl px-5 py-14">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Version {manifest.version}</p>
                <h2 className="mt-2 text-3xl font-bold">All platforms and installers</h2>
              </div>
              <a
                href={manifest.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-ember-700 underline dark:text-ember-400"
              >
                Release page <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {pending > 0 && (
              <div className="mt-6 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                <CircleAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <p>
                  {pending === manifest.assets.length ? 'Installers for this version have' : `${pending} installers have`} not
                  been published yet. Sizes, checksums and download links appear here automatically when the release
                  pipeline finishes a build.
                </p>
              </div>
            )}

            <div className="card mt-6 overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-ink-200 text-xs tracking-wide text-ink-500 uppercase dark:border-ink-800 dark:text-ink-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Platform</th>
                    <th className="px-4 py-3 font-medium">Installer</th>
                    <th className="px-4 py-3 font-medium">Version</th>
                    <th className="px-4 py-3 text-right font-medium">Size</th>
                    <th className="px-4 py-3 font-medium">SHA-256</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-200 dark:divide-ink-800">
                  {manifest.assets.map((a) => (
                    <tr key={a.id} className={a.id === primary?.id ? 'bg-ember-500/6' : ''}>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold">{OS_NAME[a.os]}</div>
                        <div className="muted text-xs">{archLabel(a)}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div>{a.label}</div>
                        <div className="muted font-mono text-xs">{a.fileName}</div>
                      </td>
                      <td className="px-4 py-3.5 font-mono">{manifest.version}</td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        {a.size !== null ? formatBytes(a.size) : <span className="muted">Pending</span>}
                      </td>
                      <td className="px-4 py-3.5">
                        {a.sha256 ? (
                          <span className="inline-flex items-center gap-1">
                            <code className="font-mono text-xs" title={a.sha256}>
                              {a.sha256.slice(0, 12)}…{a.sha256.slice(-6)}
                            </code>
                            <CopyButton value={a.sha256} />
                          </span>
                        ) : (
                          <span className="muted">Pending</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <DownloadLink asset={a} className="btn-secondary !px-3 !py-1.5">
                          <DownloadIcon className="h-4 w-4" /> .{a.format}
                        </DownloadLink>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-8 grid gap-5 lg:grid-cols-2">
              <div className="card p-6">
                <h3 className="text-lg font-bold">Release notes · v{manifest.version}</h3>
                <ul className="mt-3 space-y-2 text-sm">
                  {manifest.notes.map((n) => (
                    <li key={n} className="flex gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-ember-600 dark:text-ember-400" />
                      <span>{n}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <ChecksumVerifier manifest={manifest} />
            </div>
          </section>

          <section className="border-t border-ink-200 dark:border-ink-800">
            <div className="mx-auto max-w-6xl px-5 py-14">
              <p className="eyebrow">After installing</p>
              <h2 className="mt-2 text-3xl font-bold">Optional add-ons</h2>
              <p className="muted mt-3 max-w-3xl">
                The app works straight away for spreadsheets, PDF editing and most converters. Word, Excel and
                PowerPoint conversion needs the free LibreOffice, and OCR for scans needs the free Tesseract.
                Install them once and the app finds them by itself.
              </p>
              <Link to="/setup" className="btn-secondary mt-5">Step-by-step add-on guide</Link>
            </div>
          </section>

          <section className="border-t border-ink-200 dark:border-ink-800">
            <div className="mx-auto max-w-6xl px-5 py-14">
              <p className="eyebrow">Which one should I use?</p>
              <h2 className="mt-2 text-3xl font-bold">Browser mode vs desktop app</h2>
              <div className="mt-8">
                <ModeComparison />
              </div>
            </div>
          </section>
        </>
      )}
    </SiteLayout>
  );
}
