#!/usr/bin/env node
/**
 * OfficeForge Suite - build the conversion engine as a desktop sidecar
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Runs PyInstaller on services/converter-api/sidecar.py and copies the result to
 * apps/desktop/src-tauri/binaries/officeforge-engine-<target triple>[.exe],
 * which is the name Tauri looks for.
 *
 * Needs Python 3.11+ with:  pip install -r services/converter-api/requirements.txt pyinstaller
 * Optional argument: a Rust target triple (defaults to this machine's).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const api = join(root, 'services', 'converter-api');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const triple = process.argv[2] || /host:\s*(\S+)/.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1];
const exe = process.platform === 'win32' ? '.exe' : '';

execFileSync(
  python,
  ['-m', 'PyInstaller', '--noconfirm', '--clean', '--onefile', '--name', 'officeforge-engine', '--collect-all', 'pymupdf', '--collect-submodules', 'uvicorn', '--collect-data', 'pdfplumber', '--collect-data', 'pdfminer', 'sidecar.py'],
  { cwd: api, stdio: 'inherit' },
);

const outDir = join(root, 'apps', 'desktop', 'src-tauri', 'binaries');
mkdirSync(outDir, { recursive: true });
const target = join(outDir, `officeforge-engine-${triple}${exe}`);
copyFileSync(join(api, 'dist', `officeforge-engine${exe}`), target);
console.log(`Conversion engine ready: ${target}`);
