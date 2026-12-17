/**
 * OfficeForge Suite - add-ons guide: LibreOffice and Tesseract for the desktop app
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Shown on the website at /setup and inside the app at /app/addons. Inside the
 * desktop app it also reports whether each add-on was found on this computer.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleAlert, ExternalLink, LoaderCircle, RefreshCw } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { detectPlatform, type OS } from '@/lib/detectOS';
import { engineHealth, type EngineHealth } from '@/services/engine';
import { runtimeBridge } from '@/services/runtimeBridge';

type Tab = 'windows' | 'macos' | 'linux';
const TABS: [Tab, string][] = [['windows', 'Windows'], ['macos', 'macOS'], ['linux', 'Linux']];

export const LIBREOFFICE_URL = 'https://www.libreoffice.org/download/download-libreoffice/';
export const TESSERACT_WINDOWS_URL = 'https://github.com/UB-Mannheim/tesseract/wiki';
const HOMEBREW_URL = 'https://brew.sh';

/** Opens in the default browser from the desktop app, and in a new tab on the website. */
function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (runtimeBridge.isDesktop) {
          e.preventDefault();
          void runtimeBridge.openExternal(href);
        }
      }}
      className="inline-flex items-center gap-1 font-medium text-ember-700 underline dark:text-ember-400"
    >
      {children} <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}

const Cmd = ({ children }: { children: string }) => (
  <code className="mt-1.5 block overflow-x-auto rounded-md bg-ink-900 px-3 py-2 font-mono text-xs text-ink-100 dark:bg-ink-950">{children}</code>
);

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="mt-4 space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-sm">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ember-600 font-mono text-xs font-semibold text-white">{i + 1}</span>
          <div className="min-w-0 flex-1 pt-0.5">{item}</div>
        </li>
      ))}
    </ol>
  );
}

const RESTART = <>Close {BRAND.name} completely and open it again. It finds the add-on by itself.</>;

const LIBREOFFICE: Record<Tab, ReactNode[]> = {
  windows: [
    <>Open the <Out href={LIBREOFFICE_URL}>LibreOffice download page</Out>.</>,
    <>Under "Choose your operating system", keep <b>Windows (64-bit)</b> and click the <b>Download</b> button.</>,
    <>Open the downloaded file (its name starts with <span className="font-mono">LibreOffice_</span> and ends with <span className="font-mono">.msi</span>).</>,
    <>Click <b>Next</b>, keep <b>Typical</b>, click <b>Next</b>, then <b>Install</b>. Click <b>Yes</b> if Windows asks for permission, then <b>Finish</b>.</>,
    RESTART,
  ],
  macos: [
    <>Open the <Out href={LIBREOFFICE_URL}>LibreOffice download page</Out>.</>,
    <>Choose <b>macOS (Apple Silicon)</b> and click <b>Download</b>.</>,
    <>Open the downloaded <span className="font-mono">.dmg</span> file and drag <b>LibreOffice</b> onto the <b>Applications</b> folder.</>,
    <>Open LibreOffice once from Applications so macOS approves it (right-click it and choose <b>Open</b> if macOS blocks it), then quit LibreOffice.</>,
    RESTART,
  ],
  linux: [
    <>Open a terminal.</>,
    <>On Ubuntu, Debian or Linux Mint, run:<Cmd>sudo apt install libreoffice</Cmd></>,
    <>On Fedora, run:<Cmd>sudo dnf install libreoffice</Cmd></>,
    RESTART,
  ],
};

const TESSERACT: Record<Tab, ReactNode[]> = {
  windows: [
    <>Open the <Out href={TESSERACT_WINDOWS_URL}>Tesseract installer page</Out> (built by Mannheim University Library, the usual source for Windows).</>,
    <>Click the link whose name starts with <span className="font-mono">tesseract-ocr-w64-setup</span> and ends with <span className="font-mono">.exe</span>.</>,
    <>Open the downloaded file and click <b>Next</b> until you reach <b>Choose Components</b>.</>,
    <>For languages other than English, open <b>Additional language data (download)</b> and tick the ones you need, for example <b>Arabic</b> and <b>Hindi</b>.</>,
    <>Do not change the install folder. Keep <span className="font-mono">C:\Program Files\Tesseract-OCR</span>, because that is where {BRAND.short} looks. Click <b>Install</b>, then <b>Finish</b>.</>,
    RESTART,
  ],
  macos: [
    <>If you do not have Homebrew yet, open <Out href={HOMEBREW_URL}>brew.sh</Out>, copy the install command shown there, paste it into the Terminal app and press Return.</>,
    <>In Terminal, run:<Cmd>brew install tesseract</Cmd></>,
    <>For languages other than English, also run:<Cmd>brew install tesseract-lang</Cmd></>,
    RESTART,
  ],
  linux: [
    <>Open a terminal.</>,
    <>On Ubuntu, Debian or Linux Mint, run:<Cmd>sudo apt install tesseract-ocr</Cmd></>,
    <>Add languages by their three-letter code, for example Arabic and Hindi:<Cmd>sudo apt install tesseract-ocr-ara tesseract-ocr-hin</Cmd></>,
    <>On Fedora, run:<Cmd>sudo dnf install tesseract tesseract-langpack-ara tesseract-langpack-hin</Cmd></>,
    RESTART,
  ],
};

function Status({ found, detail }: { found: boolean | null; detail?: string }) {
  if (found === null) return null;
  return found ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
      <Check className="h-3.5 w-3.5" /> Installed{detail ? ` · ${detail}` : ''}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200">
      <CircleAlert className="h-3.5 w-3.5" /> Not found on this computer
    </span>
  );
}

function AddOn({ title, size, unlocks, steps, found, detail }: { title: string; size: string; unlocks: string[]; steps: ReactNode[]; found: boolean | null; detail?: string }) {
  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{title}</h2>
        <Status found={found} detail={detail} />
      </div>
      <p className="muted mt-1 text-sm">Free and open source · {size}</p>
      <p className="mt-3 text-sm font-medium">Adds these tools:</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {unlocks.map((u) => <li key={u} className="rounded-md bg-ink-100 px-2 py-1 text-xs dark:bg-ink-800">{u}</li>)}
      </ul>
      {found ? <p className="mt-4 text-sm">Nothing to do: these tools are ready to use.</p> : <Steps items={steps} />}
    </section>
  );
}

export function AddOnsGuide() {
  const [tab, setTab] = useState<Tab>('windows');
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [checking, setChecking] = useState(runtimeBridge.isDesktop);

  const check = useCallback(async () => {
    setChecking(true);
    setHealth(await engineHealth());
    setChecking(false);
  }, []);

  useEffect(() => {
    void detectPlatform().then((p) => {
      const os: OS = p.os;
      if (os === 'macos' || os === 'linux' || os === 'windows') setTab(os);
    });
    if (runtimeBridge.isDesktop) void check();
  }, [check]);

  const desktop = runtimeBridge.isDesktop;
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-10">
      <div>
        <p className="eyebrow">Optional add-ons</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Add Office conversion and OCR</h1>
        <p className="muted mt-3">
          The {BRAND.name} desktop app works straight after installing: spreadsheets, the PDF editor, and
          converters such as images to PDF, PDF to images, PDF tables to Excel and compress. Two free programs
          add the remaining tools. Install them once and the app uses them automatically. Your files still
          never leave your computer.
        </p>
      </div>

      {!desktop && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>These add-ons are for the desktop app. Install the app first if you have not yet.</span>
          <Link to="/download" className="btn-primary !py-2">Download the desktop app</Link>
        </div>
      )}

      {desktop && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>
            {checking ? <span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" /> Checking this computer</span>
              : health ? 'This is what was found on this computer.'
              : 'The conversion engine did not answer. Close OfficeForge completely, open it again, then check again.'}
          </span>
          <button className="btn-secondary !py-2" onClick={() => void check()} disabled={checking}><RefreshCw className="h-4 w-4" /> Check again</button>
        </div>
      )}

      <div role="tablist" className="flex gap-1 border-b border-ink-200 dark:border-ink-800">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`cursor-pointer border-b-2 px-4 py-2 text-sm font-medium ${tab === id ? 'border-ember-600 text-ember-700 dark:text-ember-400' : 'border-transparent text-ink-600 dark:text-ink-400'}`}>
            {label}
          </button>
        ))}
      </div>

      <AddOn
        title="1. LibreOffice"
        size="about 350 MB"
        unlocks={['Word, Excel, PowerPoint to PDF', 'HTML, Markdown, text to PDF', 'PDF to Word', 'PDF to PowerPoint', 'PDF to PDF/A', 'Open .xls and .ods spreadsheets']}
        steps={LIBREOFFICE[tab]}
        found={desktop && health ? health.libreoffice : null}
      />
      <AddOn
        title="2. Tesseract OCR"
        size="about 50 MB"
        unlocks={['Scanned PDF to searchable PDF', 'Scan or photo to text', 'Scan to Excel tables']}
        steps={TESSERACT[tab]}
        found={desktop && health ? !!health.tesseract : null}
        detail={health?.tesseract ? `${health.ocrLanguages.length} ${health.ocrLanguages.length === 1 ? 'language' : 'languages'}` : undefined}
      />

      <p className="muted text-xs">
        LibreOffice and Tesseract are separate open-source projects and are not made by {BRAND.name}. The links
        above go to their own download pages.
      </p>
    </div>
  );
}
