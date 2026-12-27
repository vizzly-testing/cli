/**
 * Vizzly Plugin for Vitest Browser Mode
 *
 * This plugin completely replaces Vitest's native visual testing by extending
 * the expect API with a custom toMatchScreenshot matcher. Users write standard
 * Vitest tests, and Vizzly handles comparison, storage, and team collaboration.
 *
 * IMPORTANT: This plugin fully replaces Vitest's system:
 * - Extends expect API via setup file injected into browser context
 * - Disables Vitest's native screenshot system (screenshotFailures: false)
 * - Forwards captures from the Vitest Node process to the Vizzly server
 * - TDD Mode: Local comparison with instant feedback dashboard
 * - Cloud Mode: Upload to Vizzly cloud, tests always pass
 *
 * @module @vizzly-testing/vitest
 *
 * @example
 * // vitest.config.js
 * import { defineConfig } from 'vitest/config'
 * import { vizzlyPlugin } from '@vizzly-testing/vitest'
 *
 * export default defineConfig({
 *   plugins: [vizzlyPlugin()],
 *   test: {
 *     browser: {
 *       enabled: true,
 *       name: 'chromium',
 *       provider: 'playwright'
 *     }
 *   }
 * })
 *
 * @example
 * // test file - use Vitest's standard API!
 * import { expect, test } from 'vitest'
 * import { page } from 'vitest/browser'
 *
 * test('homepage looks correct', async () => {
 *   await page.goto('/')
 *   await expect(page).toMatchScreenshot('hero.png', {
 *     properties: {
 *       theme: 'dark',
 *       locale: 'en-US'
 *     },
 *     threshold: 5
 *   })
 * })
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getVizzlyInfo } from '@vizzly-testing/cli/client';

export function vizzlyPlugin() {
  return {
    name: 'vitest-vizzly',
    config() {
      // Auto-detect Vizzly server (TDD mode or cloud mode)
      // Search for .vizzly/server.json from process.cwd() up to root
      let serverUrl = process.env.VIZZLY_SERVER_URL || '';
      let buildId = process.env.VIZZLY_BUILD_ID || '';
      let failOnDiff = process.env.VIZZLY_FAIL_ON_DIFF || '';

      // Search for .vizzly/server.json in current working directory and parent directories
      let currentDir = process.cwd();
      while (currentDir !== '/') {
        let serverJsonPath = join(currentDir, '.vizzly', 'server.json');
        if (existsSync(serverJsonPath)) {
          try {
            let serverConfig = JSON.parse(
              readFileSync(serverJsonPath, 'utf-8')
            );

            if (!serverUrl && serverConfig.port) {
              serverUrl = `http://localhost:${serverConfig.port}`;
            }

            if (!failOnDiff && serverConfig.failOnDiff === true) {
              failOnDiff = 'true';
            }

            break;
          } catch {
            // Ignore malformed server.json
          }
        }
        let parentDir = resolve(currentDir, '..');
        if (parentDir === currentDir) break;
        currentDir = parentDir;
      }

      return {
        test: {
          setupFiles: [resolve(import.meta.dirname, 'setup.js')],
          env: {
            VIZZLY_SERVER_URL: serverUrl,
            VIZZLY_BUILD_ID: buildId,
            VIZZLY_FAIL_ON_DIFF: failOnDiff,
          },
          browser: {
            // Disable Vitest's native screenshot testing
            // Our custom matcher completely replaces it
            screenshotFailures: false,
            commands: {
              async vizzlySubmitScreenshot(_context, capture) {
                let { image, ...options } = capture;
                let signature = Buffer.from(
                  image?.slice(0, 12) || '',
                  'base64'
                );
                if (
                  !signature
                    .subarray(0, 8)
                    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                ) {
                  throw new Error('Vizzly capture requires PNG data');
                }
                let response = await fetch(`${serverUrl}/screenshot`, {
                  method: 'POST',
                  redirect: 'error',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    ...options,
                    image,
                    type: 'base64',
                    buildId: buildId || null,
                  }),
                });
                if (!response.ok) {
                  throw new Error(
                    `HTTP ${response.status}: ${response.statusText}`
                  );
                }
                return response.json();
              },
            },
          },
        },
      };
    },
  };
}

/**
 * Helper to get Vizzly status in tests
 *
 * @returns {Object} Vizzly client information
 * @property {boolean} enabled - Whether Vizzly is enabled
 * @property {boolean} ready - Whether client is ready
 * @property {boolean} tddMode - Whether in TDD mode
 * @property {string} serverUrl - Server URL if available
 *
 * @example
 * import { getVizzlyStatus } from '@vizzly-testing/vitest'
 *
 * test('my test', () => {
 *   const status = getVizzlyStatus()
 *   if (status.ready) {
 *     // Vizzly is available
 *   }
 * })
 */
export function getVizzlyStatus() {
  return getVizzlyInfo();
}

// Re-export client utilities for advanced usage
export { getVizzlyInfo } from '@vizzly-testing/cli/client';
