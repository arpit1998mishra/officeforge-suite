/**
 * OfficeForge Suite - desktop release manifest
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * The website never hard-codes installer links. It reads /releases.json, which the
 * release pipeline (.github/workflows/release-desktop.yml, Phase 5) regenerates on
 * every version tag with the real sizes, SHA-256 checksums and GitHub Releases URLs.
 */
import type { Arch, OS, Platform } from '@/lib/detectOS';

export type InstallerFormat = 'exe' | 'msi' | 'dmg' | 'AppImage' | 'deb';

export interface ReleaseAsset {
  id: string;
  os: Extract<OS, 'windows' | 'macos' | 'linux'>;
  arch: Exclude<Arch, 'unknown'>;
  format: InstallerFormat;
  label: string;
  fileName: string;
  url: string;
  /** Bytes. null until the pipeline has built this installer. */
  size: number | null;
  /** Lower-case hex. null until the pipeline has built this installer. */
  sha256: string | null;
}

export interface ReleaseManifest {
  product: string;
  author: string;
  website: string;
  repo: string;
  version: string;
  channel: string;
  publishedAt: string | null;
  releaseUrl: string;
  notes: string[];
  assets: ReleaseAsset[];
}

/** An installer is downloadable once the pipeline has stamped its size and checksum. */
export const isPublished = (asset: ReleaseAsset) => asset.size !== null && asset.sha256 !== null;

/** Work out what an uploaded release file is from its name. Keep in step with scripts/make-releases-json.mjs. */
export function classifyAsset(name: string): Pick<ReleaseAsset, 'id' | 'os' | 'arch' | 'format' | 'label'> | null {
  const arm = /aarch64|arm64/i.test(name);
  if (/-setup\.exe$/i.test(name)) return { id: 'windows-x64-nsis', os: 'windows', arch: 'x64', format: 'exe', label: 'Windows 64-bit installer (NSIS)' };
  if (/\.msi$/i.test(name)) return { id: 'windows-x64-msi', os: 'windows', arch: 'x64', format: 'msi', label: 'Windows 64-bit MSI package' };
  if (/\.dmg$/i.test(name)) {
    return arm
      ? { id: 'macos-arm64-dmg', os: 'macos', arch: 'arm64', format: 'dmg', label: 'macOS Apple Silicon disk image' }
      : { id: 'macos-x64-dmg', os: 'macos', arch: 'x64', format: 'dmg', label: 'macOS Intel disk image' };
  }
  if (/\.AppImage$/i.test(name)) return { id: 'linux-x64-appimage', os: 'linux', arch: 'x64', format: 'AppImage', label: 'Linux 64-bit AppImage' };
  if (/\.deb$/i.test(name)) return { id: 'linux-x64-deb', os: 'linux', arch: 'x64', format: 'deb', label: 'Debian / Ubuntu package' };
  return null;
}

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  published_at: string | null;
  body: string | null;
  assets: { name: string; size: number; browser_download_url: string; digest?: string | null }[];
}

/**
 * Ask GitHub for the newest release, so the page shows new installers the moment
 * they are published, before the website itself is redeployed.
 * Returns null if there is no release yet or GitHub cannot be reached.
 */
async function latestFromGitHub(base: ReleaseManifest, signal?: AbortSignal): Promise<ReleaseManifest | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${base.repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal });
    if (!res.ok) return null;
    const rel = (await res.json()) as GitHubRelease;
    const assets: ReleaseAsset[] = [];
    for (const a of rel.assets) {
      const kind = classifyAsset(a.name);
      if (!kind) continue;
      const sha256 = a.digest?.startsWith('sha256:') ? a.digest.slice(7) : base.assets.find((b) => b.fileName === a.name)?.sha256 ?? null;
      assets.push({ ...kind, fileName: a.name, url: a.browser_download_url, size: a.size, sha256 });
    }
    if (assets.length === 0) return null;
    const order = base.assets.map((b) => b.id);
    assets.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
    const notes = (rel.body ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter((l) => l && !l.startsWith('#')).slice(0, 8);
    return {
      ...base,
      version: rel.tag_name.replace(/^v/, ''),
      publishedAt: rel.published_at,
      releaseUrl: rel.html_url,
      notes: notes.length ? notes : base.notes,
      assets,
    };
  } catch {
    return null;
  }
}

/** Compare dotted version numbers: positive when a is newer. */
const compareVersions = (a: string, b: string) => {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

export async function loadReleases(signal?: AbortSignal): Promise<ReleaseManifest> {
  const bundled = await loadBundled(signal);
  const live = await latestFromGitHub(bundled, signal);
  // Prefer GitHub when it has installers and is at least as new as the bundled manifest.
  if (live && (compareVersions(live.version, bundled.version) >= 0 || !bundled.assets.some(isPublished))) return live;
  return bundled;
}

async function loadBundled(signal?: AbortSignal): Promise<ReleaseManifest> {
  const res = await fetch(`${import.meta.env.BASE_URL}releases.json`, { cache: 'no-cache', signal });
  if (!res.ok) throw new Error(`Could not load the release list (HTTP ${res.status})`);
  const data = (await res.json()) as ReleaseManifest;
  if (!data.version || !Array.isArray(data.assets)) throw new Error('The release list is malformed');
  return data;
}

const PREFERRED_FORMAT: Record<ReleaseAsset['os'], InstallerFormat> = {
  windows: 'exe',
  macos: 'dmg',
  linux: 'AppImage',
};

/** The installer to highlight for a visitor, or null on phones and unknown systems. */
export function pickPrimary(manifest: ReleaseManifest, platform: Platform): ReleaseAsset | null {
  const { os } = platform;
  if (os !== 'windows' && os !== 'macos' && os !== 'linux') return null;
  const forOS = manifest.assets.filter((a) => a.os === os);
  const format = PREFERRED_FORMAT[os];
  return (
    forOS.find((a) => a.format === format && a.arch === platform.arch) ??
    forOS.find((a) => a.format === format) ??
    forOS[0] ??
    null
  );
}

/** Other installers for the same operating system, shown beside the main button. */
export function pickAlternates(manifest: ReleaseManifest, primary: ReleaseAsset): ReleaseAsset[] {
  return manifest.assets.filter((a) => a.os === primary.os && a.id !== primary.id);
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
