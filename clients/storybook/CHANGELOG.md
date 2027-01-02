# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.9.0] - 2027-01-02

Storybook now verifies the local Vizzly server before sending screenshots. The preview server only serves files from your Storybook build.

Stop your TDD server and run `pnpm add -D @vizzly-testing/cli@0.42.0 @vizzly-testing/storybook@0.9.0`. Restart the server, run `pnpm exec vizzly storybook ./storybook-static` and check a story in the dashboard.

[Local screenshot verification](https://github.com/vizzly-testing/cli/security/advisories/GHSA-63c2-mphp-rg62) · [Full changelog](https://github.com/vizzly-testing/cli/compare/storybook/v0.8.2...storybook/v0.9.0)

## [0.8.2] - 2026-11-02

## What's Changed

Release v0.8.2

See the full diff for detailed changes.

## [0.8.1] - 2026-10-29

## What's Changed

Release v0.8.1

See the full diff for detailed changes.

## [0.8.0] - 2026-06-01

## What's Changed

### Added
- Added support and documentation for Storybook 10 projects.
- Added a CLI-discoverable plugin entrypoint at `@vizzly-testing/storybook/plugin`.
- Added `--no-headless`, `--no-full-page`, `--timeout`, and
  `--request-timeout` command options.
- Added per-story screenshot metadata for cloud uploads, including story ID,
  story title, story name, viewport name, viewport size, browser, URL, and
  custom `parameters.vizzly.screenshot.properties`.
- Added per-story support for screenshot `threshold`, `minClusterSize`,
  `fullPage`, `omitBackground`, `timeout`, and `requestTimeout` overrides.

### Changed
- Screenshots now default to full-page capture. Use `--no-full-page` or
  `storybook.screenshot.fullPage: false` for viewport-only captures.
- Default concurrency is now auto-detected from CPU cores instead of using a
  fixed value.
- Include, exclude, and interaction hook patterns now match against more story
  fields, including ID, title/name, title, name, and import path.
- Cloud run configuration now honors shared comparison settings such as
  `comparison.threshold` and `comparison.minClusterSize`.
- JavaScript install and build examples now use `pnpm`.

### Fixed
- Fixed Storybook story URL capture so uploaded screenshots include the isolated
  story preview URL.
- Fixed Storybook navigation fallback when client-side story rendering does not
  complete before the configured timeout.
- Fixed cloud run finalization so builds are marked failed when screenshot
  capture has errors and finalized successfully when no stories are found.
- Fixed static Storybook server shutdown so open connections do not keep the
  process alive.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.7.0...storybook/v0.8.0

## [0.7.0] - 2026-02-16

## What's Changed

### Added
- Page URL is now automatically captured with each screenshot and sent as a property. This enables the Vizzly dashboard to link screenshots to their corresponding Storybook story URLs for easier navigation.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.6.0...storybook/v0.7.0

## [0.6.0] - 2026-02-13

## What's Changed

No changes to Storybook plugin in this release.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.5.0...storybook/v0.6.0

## [0.5.0] - 2026-02-13

## What's Changed

### Added
- Support for `tags: ['vizzly-skip']` to skip stories during screenshot capture - now the recommended approach over `parameters.vizzly.skip`
- Configurable browser type via `--browser <type>` flag and `browser.type` config option - supports chromium, firefox, and webkit
- Improved error messages when browsers aren't installed, including helpful CI setup instructions

### Fixed
- Story filtering via `vizzly-skip` tag now works correctly during story discovery (fixes #215)

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.4.0...storybook/v0.5.0

## [0.4.0] - 2026-01-30

## What's Changed

### Changed
- Improved git detection in CI environments (GitHub Actions, GitLab, etc.) by using the CLI's plugin API instead of fragile dynamic imports
- Updated peer dependency to `@vizzly-testing/cli >= 0.24.0` for better git detection support
- Better handling of PR builds - now correctly detects branch names and commit SHAs in merge commits

### Fixed
- Fixed incorrect git information (wrong branch, wrong commit SHA) in PR builds
- Fixed plugin breaking in some environments due to failed dynamic imports

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.3.0...storybook/v0.4.0

## [0.3.0] - 2026-01-30

## What's Changed

### Changed
- **BREAKING:** Migrated from Puppeteer to Playwright for browser automation
  - Replace `puppeteer` dependency with `playwright-core`
  - This significantly improves screenshot performance and reliability in CI environments
  - Screenshots now complete in <1 second instead of timing out after 60+ seconds
  - **~47x performance improvement** for Storybook navigation (94s → 2s for 10 screenshots) thanks to client-side story navigation
  - If you have custom browser configurations, you may need to update them for Playwright compatibility

### Fixed
- Fixed critical screenshot timeout issues in CI environments caused by Puppeteer's parallel capture limitations
- Improved browser context isolation for parallel workers, preventing race conditions
- Removed deprecated Chrome flags that caused hangs and inconsistent behavior
- Added screenshot consistency flags (`--force-color-profile=srgb`, `--hide-scrollbars`) for more reliable visual comparisons

### Added
- Client-side navigation for Storybook stories using Storybook's internal event system
  - First story per tab uses full page load to initialize Storybook
  - Subsequent stories use fast client-side navigation with `storyRendered` event handling
- Tasks are now sorted by viewport to minimize resize operations and improve performance
- Support for `vizzlyPlugin` field in package.json for plugin registration (replacing nested `vizzly.plugin` format)

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.2.0...storybook/v0.3.0

## [0.2.0] - 2026-01-29

# v0.2.0

## What's Changed

### Added
- **Tab pool architecture** - Reuses browser tabs instead of creating/destroying per story for significantly better performance
- **Tab recycling** - Automatically closes and recreates tabs after 10 uses to prevent memory leaks
- **Automatic retry** - On timeout/crash, closes bad tab and retries with a fresh one
- **Tab state reset** - Clears cookies/localStorage between uses to ensure clean test state
- **Progress tracking** - Shows ETA and completion percentage in TTY mode
- **CI-optimized browser flags** - Same hardened browser arguments as static-site SDK for improved stability

### Fixed
- Fixed `services.get is not a function` bug by rebuilding dist after source changes
- Fixed timeout issues in CI environments through robust browser management

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.1.3...storybook/v0.2.0

## [0.1.3] - 2026-01-28

## What's Changed

### Changed
- Migrated test suite from Vitest to Node.js built-in test runner (`node:test`) for better performance and reduced dependencies
- Replaced ESLint and Prettier with Biome for unified, faster linting and formatting
- Upgraded minimum Node.js version requirement from 20.0.0 to 22.0.0
- Improved test coverage from 87% to 99%

### Fixed
- Fixed `services.get()` calls to use direct property access, resolving "services.get is not a function" errors when using the plugin in cloud mode
- Added comprehensive E2E tests that work with both `vizzly tdd run` (local TDD mode) and `vizzly run` (cloud mode)
- Improved Puppeteer performance in CI environments with optimized arguments and timeout handling

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.1.2...storybook/v0.1.3

## [0.1.2] - 2025-11-30

## What's Changed

### Changed
- **BREAKING**: Configuration file migration - plugin now uses `storybook` section in `vizzly.config.js` instead of standalone `vizzly-storybook.config.js` file. Run `vizzly init` to generate updated config structure.
- **BREAKING**: Minimum Node.js version increased to 22+ (for honeydiff compatibility)
- Removed `cosmiconfig` dependency in favor of unified Vizzly config system
- Updated default viewports: now includes both mobile (375x667) and desktop (1920x1080)
- Updated README with new configuration format and examples

### Fixed
- Plugin registration error with frozen output module (#92)

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.1.1...storybook/v0.1.2

## [0.1.1] - 2025-10-11

## What's Changed

### Fixed
- Fixed npm peer dependency conflicts by relaxing CLI version requirement from `^0.9.0` to `>=0.9.0`. This resolves installation failures when using CLI version 0.10.x or higher while still maintaining the minimum required version of 0.9.0.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/storybook/v0.1.0...storybook/v0.1.1

## [0.1.0] - 2025-10-08

## What's Changed

Release v0.1.0

See the full diff for detailed changes.

## [0.0.2] - 2025-10-08

## What's Changed

Release v0.0.2

See the full diff for detailed changes.

## [1.0.0] - 2025-10-06

### Added
- Initial release of @vizzly-testing/storybook plugin
- Auto-discovery of Storybook stories from index.json
- Support for Storybook v6, v7, and v8
- Multi-viewport screenshot capture
- Global and per-story configuration
- Interaction hooks (beforeScreenshot)
- Pattern-based story filtering (include/exclude)
- Parallel story processing with concurrency control
- CLI command registration via plugin system
- Programmatic API for advanced usage
- Comprehensive test coverage
