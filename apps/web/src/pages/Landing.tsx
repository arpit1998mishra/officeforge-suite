/**
 * OfficeForge Suite - public landing page
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, MonitorDown, ShieldCheck, WifiOff, Zap } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { MODULES } from '@/config/tools';
import { FileDrop } from '@/components/FileDrop';
import { ModeComparison } from '@/components/ModeComparison';
import { AuthorLink, SiteLayout } from '@/components/common';
import { useAppStore } from '@/store/useAppStore';

const PILLARS = [
  { icon: Zap, title: 'One interface', text: 'The same tools and layout in the browser and in the desktop app.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Editing runs on your device. The desktop app never uploads a file.' },
  { icon: WifiOff, title: 'Works offline', text: 'Install once and keep working without a connection.' },
];

export default function Landing() {
  const navigate = useNavigate();
  const addToInbox = useAppStore((s) => s.addToInbox);

  return (
    <SiteLayout>
      {/* Hero */}
      <section className="border-b border-ink-200 dark:border-ink-800">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 lg:grid-cols-[1.15fr_1fr] lg:py-24">
          <div>
            <p className="eyebrow">Spreadsheets · PDF · Converters</p>
            <h1 className="mt-4 text-4xl leading-[1.05] font-bold sm:text-6xl">
              Every office file,
              <br />
              <span className="text-ember-600 dark:text-ember-400">one workbench.</span>
            </h1>
            <p className="muted mt-6 max-w-xl text-lg">
              {BRAND.name} puts an Excel-style spreadsheet studio, a full PDF editor and a universal file
              converter in one place. Use it in your browser, or install it and work offline.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/app" className="btn-primary !px-6 !py-3 !text-base">
                Use online free <ArrowRight className="h-4.5 w-4.5" />
              </Link>
              <Link to="/download" className="btn-secondary !px-6 !py-3 !text-base">
                <MonitorDown className="h-4.5 w-4.5" /> Download desktop app
              </Link>
            </div>
            <p className="muted mt-5 text-sm">
              No account needed. Built by {BRAND.author} · <AuthorLink />
            </p>
          </div>
          <div>
            <FileDrop
              onFiles={(files) => {
                addToInbox(files);
                navigate('/app');
              }}
            />
            <p className="muted mt-3 text-center text-xs">
              Files open in your workspace and stay on this device.
            </p>
          </div>
        </div>
      </section>

      {/* Tool cards */}
      <section id="tools" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-16">
        <p className="eyebrow">The toolset</p>
        <h2 className="mt-3 text-3xl font-bold">Four modules, one workspace</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {MODULES.map((m) => (
            <Link
              key={m.id}
              to={`/app/m/${m.id}`}
              className="card group p-6 transition-colors hover:border-ember-500 dark:hover:border-ember-500"
            >
              <div className="flex items-start justify-between gap-4">
                <span className={`inline-flex h-11 w-11 items-center justify-center rounded-lg ${m.accent}`}>
                  <m.icon className="h-5.5 w-5.5" />
                </span>
                <ArrowRight className="h-5 w-5 text-ink-400 transition-transform group-hover:translate-x-1 group-hover:text-ember-600" />
              </div>
              <h3 className="mt-4 text-xl font-bold">{m.title}</h3>
              <p className="muted mt-1.5 text-sm">{m.summary}</p>
              <ul className="mt-4 flex flex-wrap gap-1.5">
                {m.tools.slice(0, 6).map((t) => (
                  <li
                    key={t.id}
                    className="rounded-md bg-ink-100 px-2 py-1 text-xs text-ink-700 dark:bg-ink-800 dark:text-ink-300"
                  >
                    {t.title}
                  </li>
                ))}
                {m.tools.length > 6 && (
                  <li className="muted px-1 py-1 text-xs">+{m.tools.length - 6} more</li>
                )}
              </ul>
            </Link>
          ))}
        </div>
      </section>

      {/* Pillars */}
      <section className="border-y border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-3">
          {PILLARS.map((p) => (
            <div key={p.title}>
              <p.icon className="h-6 w-6 text-ember-600 dark:text-ember-400" />
              <h3 className="mt-3 text-lg font-bold">{p.title}</h3>
              <p className="muted mt-1 text-sm">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Modes */}
      <section className="mx-auto max-w-6xl px-5 py-16">
        <p className="eyebrow">Two ways to run it</p>
        <h2 className="mt-3 text-3xl font-bold">Online or installed</h2>
        <div className="mt-8">
          <ModeComparison />
        </div>
      </section>
    </SiteLayout>
  );
}
