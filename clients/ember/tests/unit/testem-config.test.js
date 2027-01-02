import assert from 'node:assert';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { browserMappings, configure } from '../../src/testem-config.js';

describe('testem-config', () => {
  beforeEach(t => {
    let original = process.cwd();
    let root = mkdtempSync(join(tmpdir(), 'vizzly-testem-'));
    process.chdir(root);
    t.after(() => {
      process.chdir(original);
      rmSync(root, { recursive: true, force: true });
    });
  });

  for (let parent of [true, false]) {
    it(`rejects a linked ${parent ? '.vizzly' : 'playwright.json'} on write and cleanup`, t => {
      if (!parent && process.platform === 'win32') return t.skip();
      mkdirSync('other');
      let target = join(process.cwd(), 'other', 'playwright.json');
      writeFileSync(target, 'unchanged');
      if (parent)
        symlinkSync(join(process.cwd(), 'other'), '.vizzly', 'junction');
      else {
        mkdirSync('.vizzly');
        symlinkSync(target, join('.vizzly', 'playwright.json'));
      }
      assert.throws(() => configure({}, { headless: true }), /Expected/);
      assert.throws(() => configure({}), /Expected/);
      assert.equal(readFileSync(target, 'utf8'), 'unchanged');
    });
  }

  it('preserves the public browser mappings', () => {
    assert.deepStrictEqual(browserMappings, {
      Chrome: 'VizzlyChrome',
      chrome: 'VizzlyChrome',
      Firefox: 'VizzlyFirefox',
      firefox: 'VizzlyFirefox',
      Safari: 'VizzlyWebKit',
      safari: 'VizzlyWebKit',
      WebKit: 'VizzlyWebKit',
      webkit: 'VizzlyWebKit',
    });
  });

  describe('configure()', () => {
    it('returns config with Vizzly launchers when given empty object', () => {
      let result = configure({});
      assert.ok(result.launchers, 'should have launchers');
      assert.ok(result.launchers.VizzlyChrome, 'should have VizzlyChrome');
      assert.ok(result.launchers.VizzlyFirefox, 'should have VizzlyFirefox');
      assert.ok(result.launchers.VizzlyWebKit, 'should have VizzlyWebKit');
    });

    it('remaps Chrome to VizzlyChrome in launch_in_ci', () => {
      let result = configure({
        launch_in_ci: ['Chrome'],
      });
      assert.deepStrictEqual(result.launch_in_ci, ['VizzlyChrome']);
    });

    it('remaps Firefox to VizzlyFirefox in launch_in_ci', () => {
      let result = configure({
        launch_in_ci: ['Firefox'],
      });
      assert.deepStrictEqual(result.launch_in_ci, ['VizzlyFirefox']);
    });

    it('remaps Safari to VizzlyWebKit in launch_in_ci', () => {
      let result = configure({
        launch_in_ci: ['Safari'],
      });
      assert.deepStrictEqual(result.launch_in_ci, ['VizzlyWebKit']);
    });

    it('remaps multiple browsers in launch_in_ci', () => {
      let result = configure({
        launch_in_ci: ['Chrome', 'Firefox'],
      });
      assert.deepStrictEqual(result.launch_in_ci, [
        'VizzlyChrome',
        'VizzlyFirefox',
      ]);
    });

    it('remaps browsers in launch_in_dev', () => {
      let result = configure({
        launch_in_dev: ['Chrome'],
      });
      assert.deepStrictEqual(result.launch_in_dev, ['VizzlyChrome']);
    });

    it('preserves unknown browser names', () => {
      let result = configure({
        launch_in_ci: ['Chrome', 'IE', 'CustomBrowser'],
      });
      assert.deepStrictEqual(result.launch_in_ci, [
        'VizzlyChrome',
        'IE',
        'CustomBrowser',
      ]);
    });

    it('preserves other config options', () => {
      let result = configure({
        test_page: 'tests/index.html?hidepassed',
        launch_in_ci: ['Chrome'],
        disable_watching: true,
      });

      assert.strictEqual(result.test_page, 'tests/index.html?hidepassed');
      assert.strictEqual(result.disable_watching, true);
    });

    it('merges with existing launchers', () => {
      let result = configure({
        launchers: {
          CustomLauncher: { exe: 'custom', args: ['--test'] },
        },
      });

      assert.ok(result.launchers.CustomLauncher, 'preserves custom launcher');
      assert.ok(result.launchers.VizzlyChrome, 'adds VizzlyChrome');
    });

    it('creates correct VizzlyChrome launcher config', () => {
      let result = configure({});
      let launcher = result.launchers.VizzlyChrome;

      assert.strictEqual(launcher.exe, 'node');
      assert.ok(Array.isArray(launcher.args));
      assert.strictEqual(launcher.protocol, 'browser');

      // Check args format: [launcherPath, browserType]
      assert.ok(launcher.args[0].endsWith('vizzly-testem-launcher.js'));
      assert.strictEqual(launcher.args[1], 'chromium');
    });

    it('creates correct VizzlyFirefox launcher config', () => {
      let result = configure({});
      let launcher = result.launchers.VizzlyFirefox;

      assert.strictEqual(launcher.exe, 'node');
      assert.ok(Array.isArray(launcher.args));
      assert.strictEqual(launcher.protocol, 'browser');
      assert.ok(launcher.args[0].endsWith('vizzly-testem-launcher.js'));
      assert.strictEqual(launcher.args[1], 'firefox');
    });

    it('creates correct VizzlyWebKit launcher config', () => {
      let result = configure({});
      let launcher = result.launchers.VizzlyWebKit;

      assert.strictEqual(launcher.exe, 'node');
      assert.ok(Array.isArray(launcher.args));
      assert.strictEqual(launcher.protocol, 'browser');
      assert.ok(launcher.args[0].endsWith('vizzly-testem-launcher.js'));
      assert.strictEqual(launcher.args[1], 'webkit');
    });

    it('writes playwright.json when playwrightOptions provided', () => {
      configure({}, { headless: false, slowMo: 100, timeout: 30000 });

      let configPath = join(process.cwd(), '.vizzly', 'playwright.json');
      assert.ok(existsSync(configPath), 'should write playwright.json');

      let content = JSON.parse(readFileSync(configPath, 'utf8'));
      assert.deepStrictEqual(content, {
        headless: false,
        slowMo: 100,
        timeout: 30000,
      });
    });

    it('removes stale playwright.json when playwrightOptions is empty', () => {
      // Clean up any existing file first
      let configPath = join(process.cwd(), '.vizzly', 'playwright.json');
      configure({}, { headless: false });
      assert.ok(existsSync(configPath), 'precondition should write config');

      configure({}, {});

      assert.ok(!existsSync(configPath), 'should remove stale playwright.json');
    });

    it('handles lowercase browser names', () => {
      let result = configure({
        launch_in_ci: ['chrome', 'firefox', 'safari', 'webkit'],
      });
      assert.deepStrictEqual(result.launch_in_ci, [
        'VizzlyChrome',
        'VizzlyFirefox',
        'VizzlyWebKit',
        'VizzlyWebKit',
      ]);
    });

    it('returns new object without mutating input', () => {
      let input = {
        launch_in_ci: ['Chrome'],
        test_page: 'tests/index.html',
      };
      let inputCopy = JSON.parse(JSON.stringify(input));

      configure(input);

      assert.deepStrictEqual(input, inputCopy, 'input should not be mutated');
    });
  });
});
