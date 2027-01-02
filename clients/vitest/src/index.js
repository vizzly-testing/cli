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

import { resolve } from 'node:path';
import * as client from '@vizzly-testing/cli/client';

export function vizzlyPlugin() {
  return {
    name: 'vitest-vizzly',
    config() {
      if (typeof client.resolveCaptureServer !== 'function') {
        throw new Error(
          'This integration requires local screenshot authentication. Update @vizzly-testing/cli to 0.42.0 or later in your test project, then restart the test runner and any TDD server.'
        );
      }
      let server = client.resolveCaptureServer();
      let serverUrl = server?.url ?? '';
      let buildId = process.env.VIZZLY_BUILD_ID || '';
      let failOnDiff =
        process.env.VIZZLY_FAIL_ON_DIFF || (server?.failOnDiff ? 'true' : '');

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
                if (!server) throw new Error('No Vizzly server found');
                let { status, json } = await server.post('/screenshot', {
                  ...options,
                  image,
                  type: 'base64',
                  buildId: buildId || null,
                });
                if (status < 200 || status >= 300)
                  throw new Error(
                    `HTTP ${status}: ${json?.error || 'Screenshot failed'}`
                  );
                return json;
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
  return client.getVizzlyInfo();
}

// Re-export client utilities for advanced usage
export { getVizzlyInfo } from '@vizzly-testing/cli/client';
