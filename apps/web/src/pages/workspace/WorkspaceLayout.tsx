/**
 * OfficeForge Suite - unified workspace shell (sidebar, navbar, status bar)
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Info, LayoutGrid, Menu, MonitorDown, Puzzle, PanelLeftClose, PanelLeftOpen, Wifi, WifiOff, X } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { MODULES } from '@/config/tools';
import { AuthorCredit, Logo, RuntimeBadge, ThemeToggle, useOnline } from '@/components/common';
import { runtimeBridge } from '@/services/runtimeBridge';
import { useAppStore } from '@/store/useAppStore';

function SidebarLink({
  to,
  end,
  icon: Icon,
  label,
  collapsed,
  badge,
  onNavigate,
}: {
  to: string;
  end?: boolean;
  icon: typeof LayoutGrid;
  label: string;
  collapsed: boolean;
  badge?: number;
  onNavigate(): void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
          collapsed ? 'lg:justify-center lg:px-0' : ''
        } ${
          isActive
            ? 'bg-ember-500/12 text-ember-800 dark:text-ember-300'
            : 'text-ink-600 hover:bg-ink-200/60 hover:text-ink-950 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white'
        }`
      }
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className={`flex-1 truncate ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
      {badge ? (
        <span className={`rounded-full bg-ember-600 px-1.5 text-[11px] font-semibold text-white ${collapsed ? 'lg:hidden' : ''}`}>
          {badge}
        </span>
      ) : null}
    </NavLink>
  );
}

export default function WorkspaceLayout() {
  const collapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const inboxCount = useAppStore((s) => s.inbox.length);
  const [mobileOpen, setMobileOpen] = useState(false);
  const online = useOnline();
  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="flex h-screen overflow-hidden">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-30 bg-ink-950/50 lg:hidden"
          onClick={closeMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-ink-200 bg-white transition-transform lg:static lg:translate-x-0 dark:border-ink-800 dark:bg-ink-900 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-[68px]' : 'lg:w-64'}`}
      >
        <div className={`flex h-14 items-center justify-between px-4 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
          <Link to={runtimeBridge.isDesktop ? '/app' : '/'} onClick={closeMobile} aria-label={`${BRAND.name} home`}>
            <span className={collapsed ? 'lg:hidden' : ''}>
              <Logo />
            </span>
            <span className={collapsed ? 'hidden lg:inline' : 'hidden'}>
              <Logo compact />
            </span>
          </Link>
          <button type="button" className="btn-ghost !p-2 lg:hidden" onClick={closeMobile} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          <SidebarLink to="/app" end icon={LayoutGrid} label="Home" collapsed={collapsed} badge={inboxCount} onNavigate={closeMobile} />
          <div className={`muted px-3 pt-4 pb-1 font-mono text-[11px] tracking-widest uppercase ${collapsed ? 'lg:hidden' : ''}`}>
            Modules
          </div>
          {MODULES.map((m) => (
            <SidebarLink key={m.id} to={`/app/m/${m.id}`} icon={m.icon} label={m.title} collapsed={collapsed} onNavigate={closeMobile} />
          ))}
        </nav>

        <div className="space-y-1 border-t border-ink-200 px-3 py-3 dark:border-ink-800">
          {runtimeBridge.isBrowser && (
            <SidebarLink to="/download" icon={MonitorDown} label="Get the desktop app" collapsed={collapsed} onNavigate={closeMobile} />
          )}
          <SidebarLink to="/app/addons" icon={Puzzle} label="Add-ons" collapsed={collapsed} onNavigate={closeMobile} />
          <SidebarLink to="/app/about" icon={Info} label="About" collapsed={collapsed} onNavigate={closeMobile} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ink-200 bg-white px-3 dark:border-ink-800 dark:bg-ink-900">
          <div className="flex items-center gap-1">
            <button type="button" className="btn-ghost !p-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              className="btn-ghost hidden !p-2 lg:inline-flex"
              onClick={toggleSidebar}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
            </button>
            <span className="ml-1 font-display font-semibold">Workspace</span>
          </div>
          <div className="flex items-center gap-2">
            <RuntimeBadge />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>

        <footer className="flex h-8 shrink-0 items-center justify-between gap-4 border-t border-ink-200 bg-white px-4 text-xs dark:border-ink-800 dark:bg-ink-900">
          <span className="muted flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {online ? 'Online' : 'Offline'}
            </span>
            <span className="font-mono">v{BRAND.version}</span>
          </span>
          <AuthorCredit className="muted truncate" />
        </footer>
      </div>
    </div>
  );
}
