/**
 * OfficeForge Suite - workspace home, module pages and About
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, File as FileIcon, Search, Trash2, X } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { getModule, MODULES, modulesForExtension, type ModuleDef } from '@/config/tools';
import { FileDrop } from '@/components/FileDrop';
import { AuthorLink } from '@/components/common';
import { formatBytes } from '@/lib/format';
import { runtimeBridge } from '@/services/runtimeBridge';
import { useAppStore, type InboxItem } from '@/store/useAppStore';

/** Extensions the Spreadsheet Studio opens directly. */
const SHEET_OPENABLE = ['xlsx', 'csv', 'tsv', 'json'];
/** Whether a built module can open this file type directly. */
const opensIn = (moduleId: string, ext: string) => (moduleId === 'spreadsheet' && SHEET_OPENABLE.includes(ext)) || (moduleId === 'pdf' && ext === 'pdf') || moduleId === 'convert' || moduleId === 'ocr';

function PhaseTag({ phase }: { phase: number }) {
  return (
    <span className="rounded-full border border-ink-300 px-2 py-0.5 font-mono text-[11px] tracking-wide text-ink-600 uppercase dark:border-ink-700 dark:text-ink-400">
      Phase {phase}
    </span>
  );
}

function InboxRow({ item, hideModule }: { item: InboxItem; hideModule?: string }) {
  const remove = useAppStore((s) => s.removeFromInbox);
  const targets = modulesForExtension(item.ext).filter((m) => m.id !== hideModule);
  const tooLarge = !runtimeBridge.fitsSizeLimit(item.size);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <FileIcon className="muted h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{item.name}</div>
        <div className="muted text-xs">
          {formatBytes(item.size)}
          {item.ext && ` · .${item.ext}`}
          {item.source.path && ` · ${item.source.path}`}
          {tooLarge && ' · over the 100 MB limit for server conversions; use the desktop app'}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {targets.map((m) => (
          <Link
            key={m.id}
            to={opensIn(m.id, item.ext) ? `/app/m/${m.id}?file=${item.id}` : `/app/m/${m.id}`}
            className={`rounded-md px-2 py-1 text-xs font-medium ${m.accent}`}
          >
            {opensIn(m.id, item.ext) ? `Open in ${m.title}` : m.title}
          </Link>
        ))}
        {targets.length === 0 && !hideModule && <span className="muted text-xs">No module opens this type</span>}
        <button type="button" className="btn-ghost !p-1.5" onClick={() => remove(item.id)} aria-label={`Remove ${item.name}`}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

/* --------------------------------------------------------------------- home */

export function WorkspaceHome() {
  const inbox = useAppStore((s) => s.inbox);
  const addToInbox = useAppStore((s) => s.addToInbox);
  const clearInbox = useAppStore((s) => s.clearInbox);
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return MODULES.flatMap((m) =>
      m.tools
        .filter((t) => `${t.title} ${t.description} ${m.title}`.toLowerCase().includes(q))
        .map((t) => ({ module: m, tool: t })),
    );
  }, [query]);

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-5 py-8">
      <div>
        <h1 className="text-3xl font-bold">What are you working on?</h1>
        <p className="muted mt-1.5">Open a file or pick a tool.</p>
      </div>

      <div className="relative">
        <Search className="muted pointer-events-none absolute top-1/2 left-3.5 h-4.5 w-4.5 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tools, for example merge, pivot or OCR"
          aria-label="Search tools"
          className="w-full rounded-lg border border-ink-300 bg-white py-2.5 pr-4 pl-11 text-sm placeholder:text-ink-400 dark:border-ink-700 dark:bg-ink-900"
        />
      </div>

      {results ? (
        <section>
          <h2 className="text-lg font-bold">
            {results.length} {results.length === 1 ? 'tool' : 'tools'} found
          </h2>
          {results.length === 0 ? (
            <p className="muted mt-2 text-sm">Nothing matches "{query}". Try a shorter word.</p>
          ) : (
            <ul className="card mt-3 divide-y divide-ink-200 dark:divide-ink-800">
              {results.map(({ module, tool }) => (
                <li key={`${module.id}-${tool.id}`}>
                  <Link to={`/app/m/${module.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-ink-100 dark:hover:bg-ink-800">
                    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${module.accent}`}>
                      <module.icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{tool.title}</span>
                      <span className="muted block truncate text-xs">{tool.description}</span>
                    </span>
                    <span className="muted text-xs">{module.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <FileDrop onFiles={addToInbox} compact />

          {inbox.length > 0 && (
            <section>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Open files ({inbox.length})</h2>
                <button type="button" className="btn-ghost" onClick={clearInbox}>
                  <Trash2 className="h-4 w-4" /> Clear all
                </button>
              </div>
              <ul className="card mt-3 divide-y divide-ink-200 dark:divide-ink-800">
                {inbox.map((item) => (
                  <InboxRow key={item.id} item={item} />
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="text-lg font-bold">Modules</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {MODULES.map((m) => (
                <Link key={m.id} to={`/app/m/${m.id}`} className="card group flex gap-4 p-5 transition-colors hover:border-ember-500 dark:hover:border-ember-500">
                  <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${m.accent}`}>
                    <m.icon className="h-5.5 w-5.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-display text-lg font-bold">{m.title}</span>
                      <ArrowRight className="h-4 w-4 text-ink-400 transition-transform group-hover:translate-x-1" />
                    </span>
                    <span className="muted mt-0.5 block text-sm">{m.summary}</span>
                    <span className="muted mt-2 block text-xs">{m.tools.length} tools</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- module */

function ModuleBody({ module }: { module: ModuleDef }) {
  const inbox = useAppStore((s) => s.inbox);
  const addToInbox = useAppStore((s) => s.addToInbox);
  const matching = inbox.filter((f) => module.accepts.includes(f.ext));

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-5 py-8">
      <div className="flex flex-wrap items-start gap-4">
        <span className={`inline-flex h-14 w-14 items-center justify-center rounded-xl ${module.accent}`}>
          <module.icon className="h-7 w-7" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold">{module.title}</h1>
            <PhaseTag phase={module.phase} />
          </div>
          <p className="muted mt-1.5">{module.summary}</p>
        </div>
      </div>

      <div className="rounded-lg border border-ink-300 bg-ink-100 p-4 text-sm dark:border-ink-700 dark:bg-ink-900">
        <p className="font-semibold">The editor for this module is built in Phase {module.phase}.</p>
        <p className="muted mt-1">
          The workspace shell, file handling and runtime bridge it runs on are in place. Files you open now stay
          queued below and will open here once the module is installed.
        </p>
      </div>

      <section>
        <h2 className="text-lg font-bold">
          Queued for this module ({matching.length})
        </h2>
        <p className="muted mt-1 text-sm">
          Accepts {module.accepts.map((e) => `.${e}`).join(', ')}
        </p>
        {matching.length > 0 && (
          <ul className="card mt-3 divide-y divide-ink-200 dark:divide-ink-800">
            {matching.map((item) => (
              <InboxRow key={item.id} item={item} hideModule={module.id} />
            ))}
          </ul>
        )}
        <div className="mt-3">
          <FileDrop onFiles={addToInbox} compact />
        </div>
      </section>

      <section>
        <h2 className="text-lg font-bold">Tools in this module</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {module.tools.map((t) => (
            <li key={t.id} className="card p-4">
              <div className="text-sm font-semibold">{t.title}</div>
              <div className="muted mt-1 text-sm">{t.description}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function ModulePage() {
  const { moduleId } = useParams();
  const module = getModule(moduleId);
  if (!module) return <Navigate to="/app" replace />;
  return <ModuleBody key={module.id} module={module} />;
}

/* -------------------------------------------------------------------- about */

function UpdateButton() {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    setStatus('Checking for updates');
    try {
      const version = await runtimeBridge.installUpdate(setStatus);
      if (!version) setStatus('You have the latest version.');
    } catch (err) {
      setStatus(`The update check failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4">
      <button className="btn-secondary" onClick={() => void check()} disabled={busy}>Check for updates</button>
      {status && <p className="muted mt-2 text-xs" aria-live="polite">{status}</p>}
    </div>
  );
}

export function AboutPage() {
  const { info } = runtimeBridge;
  const cap = info.capabilities;
  const rows: [string, string][] = [
    ['Runtime mode', info.mode === 'desktop' ? 'Desktop' : 'Browser'],
    ['Shell', info.shell ?? 'None (web browser)'],
    ['Native file dialogs', cap.nativeDialogs ? 'Yes' : 'No'],
    ['Folder batch queues', cap.batchFolders ? 'Yes' : 'No'],
    ['Conversions run locally', cap.localProcessing ? 'Yes' : 'No, on the conversion server'],
    ['Works offline', cap.offline ? 'Yes' : 'Editing only'],
    ['Auto-update', cap.autoUpdate ? 'Yes' : 'Not needed'],
    ['File-size limit', cap.maxFileSizeBytes === null ? 'None' : formatBytes(cap.maxFileSizeBytes)],
    ['Conversion endpoint', info.conversionEndpoint],
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-5 py-8">
      <div>
        <h1 className="text-3xl font-bold">About {BRAND.name}</h1>
        <p className="muted mt-1.5">{BRAND.tagline}</p>
      </div>

      <div className="card p-6">
        <p className="eyebrow">Author</p>
        <p className="mt-2 font-display text-2xl font-bold">{BRAND.author}</p>
        <p className="muted text-sm">{BRAND.authorRole}</p>
        <p className="mt-3 text-sm">
          Website: <AuthorLink className="text-ember-700 dark:text-ember-400" />
        </p>
        <p className="muted mt-4 font-mono text-xs">
          {BRAND.name} v{BRAND.version}
        </p>
        {cap.autoUpdate && <UpdateButton />}
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-ink-200 px-6 py-4 dark:border-ink-800">
          <h2 className="text-lg font-bold">Runtime</h2>
          <p className="muted text-sm">What the runtime bridge detected on this device.</p>
        </div>
        <dl className="divide-y divide-ink-200 text-sm dark:divide-ink-800">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 px-6 py-3">
              <dt className="muted">{k}</dt>
              <dd className="text-right font-mono text-xs">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
