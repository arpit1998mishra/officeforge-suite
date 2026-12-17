/**
 * OfficeForge Suite - shared UI pieces
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Cloud, HardDrive, Monitor, Moon, Sun } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { runtimeBridge } from '@/services/runtimeBridge';
import { resolveTheme, useAppStore, type Theme } from '@/store/useAppStore';

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
        <defs>
          <linearGradient id="of-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff7238" />
            <stop offset="1" stopColor="#c62308" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="8" fill="url(#of-logo)" />
        <path d="M8 9h11l5 5v9H8z" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        <path d="M8 15h16M14 9v14" stroke="#fff" strokeWidth="2" />
      </svg>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight">
          Office<span className="text-ember-600 dark:text-ember-400">Forge</span>
        </span>
      )}
    </span>
  );
}

/** Keeps the <html> class in sync with the chosen theme and the OS setting. */
export function useThemeSync() {
  const theme = useAppStore((s) => s.theme);
  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle('dark', resolveTheme(theme) === 'dark');
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

const THEME_ORDER: Theme[] = ['light', 'dark', 'system'];
const THEME_META = {
  light: { icon: Sun, label: 'Light theme' },
  dark: { icon: Moon, label: 'Dark theme' },
  system: { icon: Monitor, label: 'Match system theme' },
} as const;

export function ThemeToggle() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length];
  const { icon: Icon, label } = THEME_META[theme];
  return (
    <button
      type="button"
      className="btn-ghost !px-2.5"
      onClick={() => setTheme(next)}
      title={`${label}. Click for ${THEME_META[next].label.toLowerCase()}.`}
      aria-label={`${label}. Switch to ${THEME_META[next].label.toLowerCase()}.`}
    >
      <Icon className="h-4.5 w-4.5" />
    </button>
  );
}

export function RuntimeBadge() {
  const desktop = runtimeBridge.isDesktop;
  const Icon = desktop ? HardDrive : Cloud;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 px-2.5 py-1 font-mono text-[11px] tracking-wide text-ink-600 uppercase dark:border-ink-700 dark:text-ink-300"
      title={desktop ? 'Files stay on this computer' : 'Running in your browser'}
    >
      <Icon className="h-3.5 w-3.5" />
      {desktop ? 'Desktop mode' : 'Browser mode'}
    </span>
  );
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Author link that opens correctly in both runtimes. */
export function AuthorLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={BRAND.website}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (runtimeBridge.isDesktop) {
          e.preventDefault();
          void runtimeBridge.openExternal(BRAND.website);
        }
      }}
      className={`font-medium underline decoration-ember-500/50 underline-offset-4 hover:decoration-ember-500 ${className}`}
    >
      {BRAND.websiteLabel}
    </a>
  );
}

export function AuthorCredit({ className = '' }: { className?: string }) {
  return (
    <span className={className}>
      Designed and built by <span className="font-semibold">{BRAND.author}</span> · <AuthorLink />
    </span>
  );
}

export function SiteHeader() {
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `btn-ghost ${isActive ? '!text-ink-950 dark:!text-white' : ''}`;
  return (
    <header className="sticky top-0 z-30 border-b border-ink-200 bg-ink-50/85 backdrop-blur dark:border-ink-800 dark:bg-ink-950/85">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link to="/" aria-label={`${BRAND.name} home`}>
          <Logo />
        </Link>
        <nav className="flex items-center gap-1">
          <a href="/#tools" className="btn-ghost hidden sm:inline-flex">
            Tools
          </a>
          <NavLink to="/download" className={navClass}>
            Download
          </NavLink>
          <NavLink to="/setup" className={({ isActive }) => `${navClass({ isActive })} hidden md:inline-flex`}>
            Add-ons
          </NavLink>
          <ThemeToggle />
          <Link to="/app" className="btn-primary ml-1 !py-2">
            Open workspace
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-ink-200 dark:border-ink-800">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Logo compact />
          <div>
            <div className="font-semibold">
              {BRAND.name} <span className="muted font-mono text-xs font-normal">v{BRAND.version}</span>
            </div>
            <AuthorCredit className="muted" />
          </div>
        </div>
        <nav className="muted flex gap-5">
          <Link to="/app" className="hover:text-ink-950 dark:hover:text-white">
            Workspace
          </Link>
          <Link to="/download" className="hover:text-ink-950 dark:hover:text-white">
            Download
          </Link>
          <Link to="/app/about" className="hover:text-ink-950 dark:hover:text-white">
            About
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
