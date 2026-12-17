/**
 * OfficeForge Suite - application state (Zustand)
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { extensionOf, type PickedFile } from '@/services/runtimeBridge';

export type Theme = 'light' | 'dark' | 'system';

export interface InboxItem {
  id: string;
  name: string;
  size: number;
  ext: string;
  addedAt: number;
  source: PickedFile;
}

interface AppState {
  theme: Theme;
  sidebarCollapsed: boolean;
  /** Files the user has opened or dropped. Kept in memory only, never persisted. */
  inbox: InboxItem[];
  setTheme(theme: Theme): void;
  toggleSidebar(): void;
  addToInbox(files: PickedFile[]): void;
  removeFromInbox(id: string): void;
  clearInbox(): void;
}

let counter = 0;

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarCollapsed: false,
      inbox: [],
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      addToInbox: (files) =>
        set((s) => ({
          inbox: [
            ...files.map((source) => ({
              id: `f${Date.now()}-${counter++}`,
              name: source.name,
              size: source.size,
              ext: extensionOf(source.name),
              addedAt: Date.now(),
              source,
            })),
            ...s.inbox,
          ],
        })),
      removeFromInbox: (id) => set((s) => ({ inbox: s.inbox.filter((f) => f.id !== id) })),
      clearInbox: () => set({ inbox: [] }),
    }),
    {
      name: 'officeforge.app',
      partialize: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed }),
    },
  ),
);

/** Resolve 'system' against the OS setting. */
export function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
