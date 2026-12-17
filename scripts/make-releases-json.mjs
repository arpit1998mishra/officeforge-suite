#!/usr/bin/env node
/**
 * OfficeForge Suite - generate the website's download manifest from a GitHub release
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Usage: node scripts/make-releases-json.mjs <owner/repo> <tag> [output path]
 * Reads GITHUB_TOKEN from the environment. Downloads each installer once to
 * compute its SHA-256, then writes apps/web/public/releases.json.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [repo, tag, outPath = 'apps/web/public/releases.json'] = process.argv.slice(2);
if (!repo || !tag) {
  console.error('Usage: make-releases-json.mjs <owner/repo> <tag> [output]');
  process.exit(1);
}
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'officeforge-release' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

/** Keep in step with classifyAsset() in apps/web/src/services/releases.ts. */
function classify(name) {
  const arm = /aarch64|arm64/i.test(name);
  if (/-setup\.exe$/i.test(name)) return { id: 'windows-x64-nsis', os: 'windows', arch: 'x64', format: 'exe', label: 'Windows 64-bit installer (NSIS)' };
  if (/\.msi$/i.test(name)) return { id: 'windows-x64-msi', os: 'windows', arch: 'x64', format: 'msi', label: 'Windows 64-bit MSI package' };
  if (/\.dmg$/i.test(name)) return arm
    ? { id: 'macos-arm64-dmg', os: 'macos', arch: 'arm64', format: 'dmg', label: 'macOS Apple Silicon disk image' }
    : { id: 'macos-x64-dmg', os: 'macos', arch: 'x64', format: 'dmg', label: 'macOS Intel disk image' };
  if (/\.AppImage$/i.test(name)) return { id: 'linux-x64-appimage', os: 'linux', arch: 'x64', format: 'AppImage', label: 'Linux 64-bit AppImage' };
  if (/\.deb$/i.test(name)) return { id: 'linux-x64-deb', os: 'linux', arch: 'x64', format: 'deb', label: 'Debian / Ubuntu package' };
  return null;
}

const res = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers });
if (!res.ok) throw new Error(`Could not read release ${tag}: HTTP ${res.status}`);
const release = await res.json();

const order = ['windows-x64-nsis', 'windows-x64-msi', 'macos-arm64-dmg', 'macos-x64-dmg', 'linux-x64-appimage', 'linux-x64-deb'];
const assets = [];
for (const asset of release.assets) {
  const kind = classify(asset.name);
  if (!kind) continue;
  let sha256 = typeof asset.digest === 'string' && asset.digest.startsWith('sha256:') ? asset.digest.slice(7) : null;
  if (!sha256) {
    const file = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' } });
    if (!file.ok) throw new Error(`Could not download ${asset.name}: HTTP ${file.status}`);
    sha256 = createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex');
  }
  assets.push({ ...kind, fileName: asset.name, url: asset.browser_download_url, size: asset.size, sha256 });
  console.log(`${asset.name}  ${sha256}`);
}
assets.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
if (assets.length === 0) throw new Error('The release has no installers');

const notes = (release.body || '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter((l) => l && !l.startsWith('#')).slice(0, 8);
const manifest = {
  product: 'OfficeForge Suite',
  author: 'Arpit Mishra',
  website: 'https://arpitmishra.online',
  repo,
  version: tag.replace(/^v/, ''),
  channel: release.prerelease ? 'beta' : 'stable',
  publishedAt: release.published_at ?? new Date().toISOString(),
  releaseUrl: release.html_url,
  notes: notes.length ? notes : ['See the release page for details.'],
  assets,
};
writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${outPath} with ${assets.length} installers`);
