/**
 * OfficeForge Suite - Browser Mode vs Desktop Mode comparison
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { Link } from 'react-router-dom';
import { Check, Cloud, HardDrive } from 'lucide-react';
import { runtimeBridge } from '@/services/runtimeBridge';

const BROWSER_POINTS = [
  'Nothing to install; open a tab on any computer',
  'Spreadsheets and PDF editing run inside your browser',
  'Images to PDF, PDF to images and PDF to text included',
  'Office conversions, compress and OCR are in the desktop app',
  'Always the latest version',
];

const DESKTOP_POINTS = [
  'Works with no internet connection',
  'Files never leave your computer',
  'Native open and save dialogs',
  'Every converter, with compress, repair and PDF tables to Excel',
  'Office conversions and OCR with two free add-ons',
  'Queue a whole folder; no file-size limit',
  'Updates itself in the background',
];

function Column({
  icon: Icon,
  title,
  blurb,
  points,
  current,
  action,
}: {
  icon: typeof Cloud;
  title: string;
  blurb: string;
  points: string[];
  current: boolean;
  action: React.ReactNode;
}) {
  return (
    <div className={`card flex flex-col p-6 ${current ? 'ring-2 ring-ember-500' : ''}`}>
      <div className="flex items-center justify-between">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-ink-100 dark:bg-ink-800">
          <Icon className="h-5 w-5" />
        </span>
        {current && <span className="eyebrow">You are here</span>}
      </div>
      <h3 className="mt-4 text-xl font-bold">{title}</h3>
      <p className="muted mt-1 text-sm">{blurb}</p>
      <ul className="mt-5 flex-1 space-y-2.5 text-sm">
        {points.map((p) => (
          <li key={p} className="flex gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-ember-600 dark:text-ember-400" />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6">{action}</div>
    </div>
  );
}

export function ModeComparison() {
  const desktop = runtimeBridge.isDesktop;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Column
        icon={Cloud}
        title="Online Browser Mode"
        blurb="Instant access from anywhere."
        points={BROWSER_POINTS}
        current={!desktop}
        action={
          <Link to="/app" className="btn-secondary w-full">
            Use online free
          </Link>
        }
      />
      <Column
        icon={HardDrive}
        title="Desktop App Mode"
        blurb="Offline privacy and local batch queues."
        points={DESKTOP_POINTS}
        current={desktop}
        action={
          desktop ? (
            <span className="btn-secondary w-full cursor-default">Installed on this computer</span>
          ) : (
            <Link to="/download" className="btn-primary w-full">
              Download desktop app
            </Link>
          )
        }
      />
    </div>
  );
}
