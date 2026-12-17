/**
 * OfficeForge Suite - visitor platform detection for the download portal
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */

export type OS = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'unknown';
export type Arch = 'x64' | 'arm64' | 'unknown';

export interface Platform {
  os: OS;
  arch: Arch;
  /** False when the CPU type is a best guess (Safari on a Mac hides it). */
  archConfident: boolean;
  label: string;
}

interface UADataValues {
  platform?: string;
  architecture?: string;
  bitness?: string;
}
interface UAData {
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<UADataValues>;
}

function osFromUserAgent(): OS {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  // iPadOS identifies as a Mac but has a touch screen.
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Linux|X11|CrOS/i.test(ua)) return 'linux';
  return 'unknown';
}

/** Read the GPU name; Chrome and Firefox on a Mac expose "Apple M1" or "Intel ...". */
function macArchFromGpu(): Arch {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return 'unknown';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (/Apple M\d/i.test(renderer)) return 'arm64';
    if (/Intel|AMD|Radeon|NVIDIA/i.test(renderer)) return 'x64';
  } catch {
    /* WebGL blocked: fall through */
  }
  return 'unknown';
}

function describe(os: OS, arch: Arch): string {
  switch (os) {
    case 'windows':
      return arch === 'arm64' ? 'Windows on ARM' : 'Windows 64-bit';
    case 'macos':
      return arch === 'x64' ? 'macOS (Intel)' : 'macOS (Apple Silicon)';
    case 'linux':
      return arch === 'arm64' ? 'Linux ARM64' : 'Linux 64-bit';
    case 'android':
      return 'Android';
    case 'ios':
      return 'iPhone / iPad';
    default:
      return 'your device';
  }
}

export async function detectPlatform(): Promise<Platform> {
  let os = osFromUserAgent();
  let arch: Arch = 'unknown';
  let archConfident = false;

  const uaData = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
  if (uaData) {
    try {
      const v = await uaData.getHighEntropyValues(['architecture', 'bitness']);
      const p = (v.platform ?? uaData.platform ?? '').toLowerCase();
      if (p.includes('win')) os = 'windows';
      else if (p.includes('mac')) os = 'macos';
      else if (p.includes('android')) os = 'android';
      else if (p.includes('linux') || p.includes('chrome os')) os = 'linux';
      if (v.architecture === 'arm') arch = 'arm64';
      else if (v.architecture === 'x86') arch = 'x64';
      archConfident = arch !== 'unknown';
    } catch {
      /* hints denied: keep the user-agent result */
    }
  }

  if (arch === 'unknown') {
    if (os === 'macos') {
      const guess = macArchFromGpu();
      archConfident = guess !== 'unknown';
      // Every Mac sold since 2020 is Apple Silicon, so that is the default.
      arch = guess === 'unknown' ? 'arm64' : guess;
    } else if (os === 'windows' || os === 'linux') {
      const armHint = /aarch64|arm64/i.test(navigator.userAgent);
      arch = armHint ? 'arm64' : 'x64';
      archConfident = true;
    }
  }

  return { os, arch, archConfident, label: describe(os, arch) };
}

export const isDesktopOS = (os: OS) => os === 'windows' || os === 'macos' || os === 'linux';
