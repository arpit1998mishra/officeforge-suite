/**
 * OfficeForge Suite - drag-and-drop / browse entry point
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Dropped or picked files go into the workspace inbox, where they are routed
 * to the module that opens them.
 */
import { useState, type DragEvent } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { ALL_EXTENSIONS } from '@/config/tools';
import { fromBrowserFile, runtimeBridge, type PickedFile } from '@/services/runtimeBridge';

interface Props {
  onFiles(files: PickedFile[]): void;
  compact?: boolean;
}

export function FileDrop({ onFiles, compact = false }: Props) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files).map(fromBrowserFile);
    if (files.length) onFiles(files);
  };

  const browse = async () => {
    setBusy(true);
    try {
      const files = await runtimeBridge.openFiles({
        multiple: true,
        filters: [{ name: 'Documents, spreadsheets and images', extensions: ALL_EXTENSIONS }],
      });
      if (files.length) onFiles(files);
    } finally {
      setBusy(false);
    }
  };

  const browseFolder = async () => {
    setBusy(true);
    try {
      const folder = await runtimeBridge.pickFolder();
      if (folder?.files.length) onFiles(folder.files);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`rounded-xl border-2 border-dashed text-center transition-colors ${compact ? 'p-6' : 'p-9'} ${
        over
          ? 'border-ember-500 bg-ember-500/8'
          : 'border-ink-300 bg-white dark:border-ink-700 dark:bg-ink-900'
      }`}
    >
      <Upload className="mx-auto h-8 w-8 text-ember-600 dark:text-ember-400" />
      <p className="mt-3 font-display text-lg font-semibold">Drop files here</p>
      <p className="muted mt-1 text-sm">Excel, CSV, PDF, Word, PowerPoint and images</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" onClick={browse} disabled={busy}>
          Browse files
        </button>
        {runtimeBridge.info.capabilities.batchFolders && (
          <button type="button" className="btn-secondary" onClick={browseFolder} disabled={busy}>
            <FolderOpen className="h-4 w-4" /> Add a folder
          </button>
        )}
      </div>
    </div>
  );
}
