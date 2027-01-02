# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2027-01-02

## What changed

The Testem launcher now verifies the local Vizzly server before sending screenshots. It also checks the path before saving browser settings to `.vizzly/playwright.json`.

Stop your TDD server and run `pnpm add -D @vizzly-testing/cli@0.42.0 @vizzly-testing/ember@0.2.0`. Restart the server and Testem, then check that a screenshot from your test shows up in the dashboard.

[Local screenshot verification](https://github.com/vizzly-testing/cli/security/advisories/GHSA-63c2-mphp-rg62) · [Full changelog](https://github.com/vizzly-testing/cli/compare/ember/v0.1.2...ember/v0.2.0)

## [0.1.2] - 2026-12-27

## What's Changed

Release v0.1.2

See the full diff for detailed changes.

## [0.1.1] - 2026-10-29

## What's Changed

Release v0.1.1

See the full diff for detailed changes.

## [0.1.0] - 2026-06-01

## What's Changed

### Added
- Added per-screenshot comparison options to `vizzlyScreenshot()`: `threshold` and `minClusterSize`.
- Added support for per-screenshot `buildId` and `requestTimeout` options, including forwarding them through the Ember screenshot server to Vizzly.
- Added automatic screenshot metadata for the current page URL, browser, viewport width, and viewport height so captures are easier to group, compare, and link back to preview pages.

### Changed
- Aligned the Ember SDK screenshot option contract with the other Vizzly JavaScript SDKs: Vizzly routing, comparison, timeout, and build options now stay as explicit options, while `properties` remains the custom metadata bag.
- Updated screenshot capture behavior so requested viewport dimensions are applied before capture.
- Changed full-page handling so `fullPage` only applies to page captures; app, container, and selector captures are element-sized.
- Updated cloud upload guidance to run Ember tests through `vizzly run` so uploads can be finalized correctly.
- Updated JavaScript package-management examples and test-app workflow from npm commands to pnpm commands.

### Fixed
- Fixed selector screenshots so page-only `fullPage` options are not passed to element screenshots.
- Fixed cloud-mode/no-server messaging to point users to `vizzly tdd start` for local runs or `vizzly run` for cloud uploads.
- Fixed stale `.vizzly/playwright.json` behavior by removing the generated Playwright config when no launcher options are provided.
- Simplified Chromium CI launch arguments while retaining the stability flags needed for CI environments.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/ember/v0.0.3...ember/v0.1.0

## [0.0.3] - 2026-01-07

## What's Changed

### Changed
- Removed unused remote browser configuration options (`browserWSEndpoint`, `connectOverCDP`, `rewriteUrlForDocker`) that were for an abandoned remote browser approach. Docker workflows now rely solely on the `VIZZLY_SERVER_URL` environment variable.

### Fixed
- Fixed catastrophic regex backtracking in base64 detection that caused stack overflow on large screenshots (like changelog images). Replaced with simpler non-backtracking validation logic.
- Improved error messages in screenshot server to include actual error details instead of generic 500 responses.
- Reduced console noise by only logging connection errors once instead of repeatedly.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/ember/v0.0.2...ember/v0.0.3

## [0.0.2] - 2026-01-06

## What's Changed

### Fixed
- Screenshot capture now gracefully handles connectivity errors instead of failing tests. When the Vizzly TDD server is not running or unreachable, screenshots are skipped with a console warning rather than breaking your test suite. Only intentional visual diff failures (when `failOnDiff` is enabled) will still throw errors as expected.

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/ember/v0.0.1...ember/v0.0.2

## [0.0.1] - 2026-01-06

## What's Changed

### Added
- Playwright options support via `configure()` second parameter for full control over browser launch options (headless mode, slowMo, timeout, proxy, etc.)
- `--fail-on-diff` CLI flag and per-screenshot option to control whether visual differences should fail tests (defaults to false - diffs logged as warnings)
- Graceful SDK behavior when no Vizzly server is running - screenshots are skipped instead of throwing errors

### Changed
- **BREAKING**: Renamed `vizzlySnapshot()` → `vizzlyScreenshot()` for consistency with Vizzly terminology
- **BREAKING**: Renamed `vizzly-browser` binary → `vizzly-testem-launcher` to better reflect its purpose
- Browser now runs in headless mode by default (set `headless: false` in `playwrightOptions` for headed mode)
- Visual diffs no longer fail tests by default - use `--fail-on-diff` flag or per-screenshot option to enable strict mode

### Fixed
- "Browser exited unexpectedly" error when running Ember tests with Testem - launcher now properly lets Testem manage browser lifecycle
- Improved error handling and logging with stack traces - use `VIZZLY_LOG_LEVEL=debug` for detailed output
- Exit with proper error code (1) on failures instead of always returning 0
- npm bin path format in package.json for better npm compatibility
- Repository URL format in package.json

**Full Changelog**: https://github.com/vizzly-testing/cli/compare/ember/v0.0.1-beta.1...ember/v0.0.1

## [0.0.1-beta.0] - 2026-01-04

## What's Changed

### Added

- Initial beta release of Vizzly Ember SDK for visual testing with Testem
- Custom Testem launcher using Playwright for browser control (Chromium, Firefox, WebKit)
- `vizzlyScreenshot()` helper for capturing screenshots in acceptance tests
- Automatic viewport sizing and `#ember-testing` container expansion
- TDD server auto-discovery via `.vizzly/server.json`
- Mobile viewport testing with customizable dimensions
- Support for both TDD mode (local comparison) and cloud mode

### Architecture

The SDK uses a screenshot server pattern:
- Browser tests call `vizzlyScreenshot()` which sends requests to a local screenshot server
- Screenshot server uses Playwright to capture screenshots
- Screenshots are forwarded to the Vizzly TDD server for comparison

**Full Changelog**: https://github.com/vizzly-testing/cli/commits/ember/v0.0.1-beta.0

[0.0.1-beta.0]: https://github.com/vizzly-testing/cli/releases/tag/ember/v0.0.1-beta.0
