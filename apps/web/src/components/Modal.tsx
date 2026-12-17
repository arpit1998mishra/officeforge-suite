/**
 * OfficeForge Suite - shared dialog building blocks
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export const inputClass = 'w-full rounded-md border border-ink-300 bg-white px-2.5 py-1.5 text-sm dark:border-ink-700 dark:bg-ink-950';

export function Modal({ title, close, children, footer, wide = false }: { title: string; close(): void; children: ReactNode; footer: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-ink-950/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card flex max-h-[90vh] w-full flex-col shadow-2xl ${wide ? 'max-w-4xl' : 'max-w-md'}`}>
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-3 dark:border-ink-800">
          <h2 className="text-base font-bold">{title}</h2>
          <button type="button" className="btn-ghost !p-1.5" onClick={close} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">{children}</div>
        <div className="flex justify-end gap-2 border-t border-ink-200 px-5 py-3 dark:border-ink-800">{footer}</div>
      </div>
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="mb-3 block">
    <span className="mb-1 block text-xs font-medium">{label}</span>
    {children}
  </label>
);

export const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) => (
  <label className="mb-2 flex cursor-pointer items-center gap-2">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-ember-600" />
    {label}
  </label>
);
