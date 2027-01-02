import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  applicationBinaryCandidates,
  assertPreviewRuntimeIntegrated,
  assertPreviewToolchain,
  parseBootedIOSSimulators,
  parseRegistryTypes,
  parseRuntimeEvents,
  parseSchemes,
  readPngMetadata,
  runPreviewCapture,
  saveManifest,
  schemeBuildsApplication,
  selectBootedIOSSimulator,
  selectPreviewDescriptors,
  selectScheme,
  xcodeArguments,
} from '../src/preview-runner.js';

it('refuses linked output parents before staging previews or running Xcode', async t => {
  let root = await mkdtemp(join(tmpdir(), 'vizzly-swift-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let other = join(root, 'other');
  await mkdir(other);
  await symlink(other, join(root, '.vizzly'), 'junction');
  await assert.rejects(
    runPreviewCapture({
      container: join(root, 'Fixture.xcodeproj'),
      outputPath: join(root, '.vizzly', 'nested', 'previews'),
    }),
    /linked directory/
  );
  assert.deepEqual(await readdir(other), []);
});

it('replaces a linked manifest without writing through it after upload', async t => {
  let outputPath = await mkdtemp(join(tmpdir(), 'vizzly-manifest-'));
  t.after(() => rm(outputPath, { recursive: true, force: true }));
  let original = join(outputPath, 'original');
  let target = join(outputPath, 'manifest.json');
  await writeFile(original, 'unchanged');
  await symlink(original, target);
  let manifest = { outputPath, upload: { count: 2 } };
  await saveManifest(manifest);
  assert.equal(await readFile(original, 'utf8'), 'unchanged');
  assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), manifest);
});

let simulatorList = JSON.stringify({
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [
      {
        isAvailable: true,
        name: 'iPhone 17 Pro',
        state: 'Booted',
        udid: 'PHONE-17-PRO',
      },
    ],
    'com.apple.CoreSimulator.SimRuntime.tvOS-26-5': [
      {
        isAvailable: true,
        name: 'Apple TV 4K',
        state: 'Booted',
        udid: 'APPLE-TV',
      },
    ],
    'com.apple.CoreSimulator.SimRuntime.iOS-18-5': [
      {
        isAvailable: true,
        name: 'iPhone 16',
        state: 'Shutdown',
        udid: 'SHUTDOWN-PHONE',
      },
      {
        isAvailable: false,
        name: 'Unavailable iPhone',
        state: 'Booted',
        udid: 'UNAVAILABLE-PHONE',
      },
    ],
  },
});

let previewInitializerSymbol =
  '_$s21DeveloperToolsSupport7PreviewV7SwiftUIE_6traits4bodyACSSSg_AA0D5TraitVyAC10ViewTraitsOGdAD0J0_pyScMYcctcfC';

describe('Swift preview runner contracts', () => {
  it('accepts Xcode 26.5 and newer when the required initializer is exported', () => {
    let exports = `symbols: [ '_unrelated', '${previewInitializerSymbol}' ]`;

    for (let version of ['26.5', '26.5.1', '26.6', '26.10', '27.0', '27.1.1']) {
      assert.equal(
        assertPreviewToolchain(
          `Xcode ${version}\nBuild version 27A9275`,
          exports
        ),
        version
      );
    }
  });

  it('requires Xcode 26.5 or newer even when the initializer is exported', () => {
    for (let version of ['16.4', '26', '26.0', '26.4', '26.4.9']) {
      assert.throws(
        () =>
          assertPreviewToolchain(
            `Xcode ${version}`,
            `'${previewInitializerSymbol}'`
          ),
        error =>
          error.message.includes('requires Xcode 26.5 or newer') &&
          error.message.includes(`found Xcode ${version}`) &&
          error.message.includes('DEVELOPER_DIR')
      );
    }
  });

  it('rejects an incompatible preview SDK with an actionable error', () => {
    for (let exports of [
      'symbols: []',
      `symbols: [ '${previewInitializerSymbol}Changed' ]`,
    ]) {
      assert.throws(
        () => assertPreviewToolchain('Xcode 27.1', exports),
        error =>
          error.message.includes('Unsupported preview ABI for Xcode 27.1') &&
          error.message.includes(
            'does not export the SwiftUI preview initializer'
          ) &&
          error.message.includes('DEVELOPER_DIR')
      );
    }
  });

  it('reports an unrecognized Xcode version instead of assuming compatibility', () => {
    for (let output of ['', 'Xcode unknown', 'Xcode 26.invalid']) {
      assert.throws(
        () => assertPreviewToolchain(output, `'${previewInitializerSymbol}'`),
        /Could not determine the active Xcode version/
      );
    }
  });

  it('reuses normal Xcode DerivedData for incremental builds', () => {
    let args = xcodeArguments({
      configuration: 'Debug',
      container: '/tmp/PreviewFixture.xcodeproj',
      device: 'PHONE-17-PRO',
      scheme: 'PreviewFixture',
    });

    assert.ok(!args.includes('-derivedDataPath'));
  });

  it('auto-selects the only shared Xcode scheme', () => {
    let schemes = parseSchemes(
      JSON.stringify({ project: { schemes: ['PreviewFixture'] } })
    );

    assert.deepEqual(selectScheme(schemes), {
      name: 'PreviewFixture',
      selection: 'automatic',
    });
  });

  it('distinguishes app schemes from Swift package library schemes', () => {
    let appSettings = JSON.stringify([
      { buildSettings: { FULL_PRODUCT_NAME: 'PreviewFixture.app' } },
    ]);
    let librarySettings = JSON.stringify([
      {
        buildSettings: { FULL_PRODUCT_NAME: 'VizzlyPreviewRuntime.framework' },
      },
    ]);

    assert.equal(schemeBuildsApplication(appSettings), true);
    assert.equal(schemeBuildsApplication(librarySettings), false);
  });

  it('requires an explicit scheme when an Xcode container has several', () => {
    assert.throws(
      () => selectScheme(['App', 'AppTests']),
      /More than one Xcode scheme is available.*--scheme <scheme>/s
    );
    assert.throws(
      () => selectScheme(['App'], 'Missing'),
      /Missing is not an available Xcode scheme/
    );
  });

  it('finds only available, booted iOS Simulators', () => {
    assert.deepEqual(parseBootedIOSSimulators(simulatorList), [
      {
        name: 'iPhone 17 Pro',
        runtime: 'iOS 26.5',
        udid: 'PHONE-17-PRO',
      },
    ]);
  });

  it('auto-selects the only booted iOS Simulator', () => {
    assert.deepEqual(
      selectBootedIOSSimulator(parseBootedIOSSimulators(simulatorList)),
      {
        name: 'iPhone 17 Pro',
        runtime: 'iOS 26.5',
        selection: 'automatic',
        udid: 'PHONE-17-PRO',
      }
    );
  });

  it('requires an explicit choice when multiple iOS Simulators are booted', () => {
    let simulators = [
      {
        name: 'iPhone 17 Pro',
        runtime: 'iOS 26.5',
        udid: 'PHONE-17-PRO',
      },
      {
        name: 'iPad Pro 13-inch',
        runtime: 'iOS 26.5',
        udid: 'IPAD-PRO',
      },
    ];

    assert.throws(
      () => selectBootedIOSSimulator(simulators),
      error =>
        error.message.includes('More than one iOS Simulator is booted') &&
        error.message.includes('iPad Pro 13-inch (iOS 26.5, IPAD-PRO)') &&
        error.message.includes('Pass --device <udid> to choose one')
    );
  });

  it('explains how to recover when no iOS Simulator is booted', () => {
    assert.throws(
      () => selectBootedIOSSimulator([]),
      /No booted iOS Simulator was found.*Open Simulator or boot one from Xcode/
    );
  });

  it('honors an explicitly selected booted Simulator', () => {
    let simulators = parseBootedIOSSimulators(simulatorList);
    assert.equal(
      selectBootedIOSSimulator(simulators, 'PHONE-17-PRO').selection,
      'explicit'
    );
    assert.throws(
      () => selectBootedIOSSimulator(simulators, 'NOT-BOOTED'),
      /NOT-BOOTED is not a booted iOS Simulator/
    );
  });

  it('discovers generated stock #Preview registry types from Mach-O symbols', () => {
    let output = [
      '_$s13PreviewFixture0017PreviewFixtureswift_tAFJhfMX1_0_15RegistryfMu_VMn',
      '_main',
      '_$s13PreviewFixture0017PreviewFixtureswift_tAFJhfMX1_0_15RegistryfMu_VMn',
      '_$s13PreviewFixture0017PreviewFixtureswift_tAFJhfMX2_0_15RegistryfMu_VMn',
    ].join('\n');

    assert.deepEqual(parseRegistryTypes(output), [
      '13PreviewFixture0017PreviewFixtureswift_tAFJhfMX1_0_15RegistryfMu_V',
      '13PreviewFixture0017PreviewFixtureswift_tAFJhfMX2_0_15RegistryfMu_V',
    ]);
  });

  it('selects one preview by exact name or a small group by glob', () => {
    let previews = [
      { name: 'Race cockpit · phone', registryType: 'PhoneRegistry' },
      { name: 'Race cockpit · landscape', registryType: 'LandscapeRegistry' },
      { name: 'Track · event', registryType: 'TrackRegistry' },
    ];

    assert.deepEqual(selectPreviewDescriptors(previews, 'Track · event'), [
      previews[2],
    ]);
    assert.deepEqual(
      selectPreviewDescriptors(previews, 'Race cockpit*'),
      previews.slice(0, 2)
    );
    assert.throws(
      () => selectPreviewDescriptors(previews, 'Missing'),
      /No SwiftUI previews matched.*Race cockpit · phone.*Track · event/s
    );
  });

  it('finds the built app executable with or without a debug dylib', () => {
    let appPath = '/tmp/Build/PreviewFixture.app';
    let settings = {
      EXECUTABLE_NAME: 'PreviewFixture',
      EXECUTABLE_PATH: 'PreviewFixture.app/PreviewFixture',
      PRODUCT_NAME: 'PreviewFixture',
      TARGET_BUILD_DIR: '/tmp/Build',
    };

    assert.deepEqual(applicationBinaryCandidates(appPath, settings), [
      join(appPath, 'PreviewFixture'),
      join(appPath, 'PreviewFixture.debug.dylib'),
    ]);
  });

  it('explains how to integrate a missing app-linked preview runtime', async () => {
    let appPath = await mkdtemp(join(tmpdir(), 'vizzly-unlinked-app-'));

    try {
      await assert.rejects(
        assertPreviewRuntimeIntegrated(appPath, {}),
        error =>
          error.message.includes(
            'VizzlyPreviewRuntime is not linked and embedded in the app'
          ) &&
          error.message.includes(
            'Add the VizzlyPreviewRuntime Swift package'
          ) &&
          error.message.includes('VizzlyPreviewRuntime.install()')
      );
    } finally {
      await rm(appPath, { recursive: true, force: true });
    }
  });

  it('ignores app logs and reads versioned runtime completion events', () => {
    let output = [
      'ordinary app log',
      'VIZZLY_PREVIEW_EVENT {"protocolVersion":1,"type":"preview-resolved","name":"Card"}',
      'VIZZLY_PREVIEW_EVENT {"protocolVersion":1,"type":"capture-complete","filename":"vizzly-preview.png"}',
    ].join('\n');

    assert.deepEqual(
      parseRuntimeEvents(output).map(event => event.type),
      ['preview-resolved', 'capture-complete']
    );
  });

  it('validates observable PNG dimensions and content hash', () => {
    let png = Buffer.alloc(45);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.writeUInt32BE(13, 8);
    png.write('IHDR', 12, 'ascii');
    png.writeUInt32BE(393, 16);
    png.writeUInt32BE(852, 20);
    png.writeUInt32BE(0, 33);
    png.write('IEND', 37, 'ascii');

    let metadata = readPngMetadata(png);
    assert.equal(metadata.width, 393);
    assert.equal(metadata.height, 852);
    assert.match(metadata.sha256, /^[a-f0-9]{64}$/);
  });

  it('rejects a non-PNG capture', () => {
    assert.throws(() => readPngMetadata(Buffer.from('not a png')), /valid PNG/);
    let truncated = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.from([0, 0, 0, 13]),
      Buffer.from('IHDR'),
    ]);
    assert.throws(() => readPngMetadata(truncated), /valid PNG/);
  });
});
