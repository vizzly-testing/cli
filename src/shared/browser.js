/**
 * Browser utilities for opening URLs
 */

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { isWebUrl } from './api-url.js';
import { captureProcessEnv } from './capture-environment.js';

export function isValidBrowserUrl(value, { localReport = false } = {}) {
  if (!localReport) return isWebUrl(value);
  if (typeof value !== 'string' || !value.startsWith('file:///')) return false;
  let url = URL.parse(value);
  return Boolean(
    url &&
      !url.host &&
      !url.pathname.startsWith('//') &&
      url.pathname.endsWith('.html') &&
      !url.search &&
      !url.hash
  );
}

export async function openBrowser(value, options) {
  if (!isValidBrowserUrl(value, options)) return false;
  let url = new URL(value).href;
  return new Promise(resolve => {
    let command = 'xdg-open';
    if (process.platform === 'darwin') command = 'open';
    if (process.platform === 'win32') {
      if (!process.env.SystemRoot) return resolve(false);
      command = join(process.env.SystemRoot, 'explorer.exe');
    }

    // Some launchers stay in the foreground. Bound the attempt so login and
    // other CLI workflows can continue using the displayed URL.
    execFile(
      command,
      [url],
      { timeout: 5000, killSignal: 'SIGKILL', env: captureProcessEnv() },
      error => {
        if (error) {
          // Browser opening failed, but don't throw - user can manually open
          resolve(false);
        } else {
          resolve(true);
        }
      }
    );
  });
}
