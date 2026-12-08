// Playwright-core loader — cùng pattern scripts/test-hatch-contrast.mjs / test-tiles-soak.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32'
    ? `file:///${abs.replace(/\\/g, '/')}`
    : `file://${abs}`;
}

function playwrightPrefix() {
  if (process.env.PLAYWRIGHT_CORE_PREFIX) return process.env.PLAYWRIGHT_CORE_PREFIX;
  return process.platform === 'win32'
    ? path.join(os.tmpdir(), 'qh-pw-core')
    : '/tmp';
}

export async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = playwrightPrefix();
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core@1.49.1');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

export function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

export async function launchBrowser({ exposeGc = false, args = [] } = {}) {
  const chrome = chromePath();
  if (!chrome) throw new Error('Không tìm thấy Chrome (CHROME_PATH hoặc đường dẫn hệ thống)');
  const chromium = await loadChromium();
  const launchArgs = ['--no-sandbox', '--disable-dev-shm-usage', ...args];
  if (exposeGc) launchArgs.push('--js-flags=--expose-gc');
  return chromium.launch({
    executablePath: chrome,
    headless: true,
    args: launchArgs
  });
}
