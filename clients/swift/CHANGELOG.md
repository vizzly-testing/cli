# Vizzly Swift SDK Changelog

## [0.1.4] - 2027-01-02

XCTest now verifies the local Vizzly server before sending screenshots.

- `vizzly tdd run` passes the session to Xcode, including when you use a custom port.
- SwiftUI preview capture checks the output folder before replacing files.

Stop your TDD server and update `@vizzly-testing/cli` to `0.42.0`. The CLI and Swift package share a repository, so choose **Exact Version** `0.1.4` in Xcode and rebuild your test target. For SwiftUI previews, update `@vizzly-testing/swift` to `0.1.4` too. Restart the server and check the screenshot count.

[Local screenshot verification](https://github.com/vizzly-testing/cli/security/advisories/GHSA-63c2-mphp-rg62) · [Full changelog](https://github.com/vizzly-testing/cli/compare/swift/v0.1.3...swift/v0.1.4)

## [0.1.3] - 2026-10-29

## What's Changed

Release v0.1.3

See the full diff for detailed changes.


## [0.1.2] - 2026-10-02

## What's Changed

Release v0.1.2

See the full diff for detailed changes.


## [0.1.1] - 2026-09-30

## What's Changed

Release v0.1.1

See the full diff for detailed changes.


All notable changes to the Vizzly Swift SDK will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added `vizzly previews` for rendering the SwiftUI `#Preview`
  declarations already in an iOS app.
- Added the `VizzlyPreviewRuntime` Swift Package product required for preview
  capture.
- Added fixed layouts, portrait and landscape traits, and `--include` filtering
  for focused local runs.
- Added automatic selection when there is one project, shared scheme, and
  booted Simulator. Ambiguous choices require an explicit option.
- Added preview failure reporting. Successful screenshots are kept when another
  preview fails.
- Added local TDD review, cloud uploads, local-only output, configuration, and a
  JSON manifest.
- Kept the existing `Vizzly` and `VizzlyXCTest` APIs and package dependencies
  unchanged.

## [0.1.0] - 2026-06-01

### What's Changed

This is the first tagged release of the Vizzly Swift SDK. It gives iOS and
macOS test suites a small Swift Package Manager client for sending screenshots
to Vizzly from XCTest, without needing each app to hand-roll the HTTP payloads
or local TDD server discovery.

### Added

- Added the `Vizzly` Swift package with two library products:
  - `Vizzly`, the core screenshot upload client.
  - `VizzlyXCTest`, convenience helpers for `XCTestCase`, `XCUIApplication`,
    and `XCUIElement`.
- Added local TDD server discovery through `VIZZLY_SERVER_URL`,
  project-local `.vizzly/server.json`, global `.vizzly/server.json`, and the
  default TDD port fallback.
- Added screenshot uploads with base64 PNG payloads, `buildId` support,
  request timeouts, and graceful disabling after connection or server failures.
- Added XCTest-friendly metadata capture for platform, device, OS, viewport,
  and element type while still letting user-provided `properties` win.
- Added comparison options for `threshold`, `minClusterSize`, and `fullPage`
  so Swift screenshots use the same option contract as the other SDKs.
- Added `failOnDiff` support from explicit client configuration,
  `VIZZLY_FAIL_ON_DIFF`, and discovered TDD server settings.

### Tested

- Added Swift unit coverage for payload shape, comparison options, build IDs,
  metadata merging, disabled clients, and client state.
- Added Swift SDK E2E coverage that runs through the real local Vizzly TDD
  server and verifies screenshots can be uploaded, repeated, and matched.
- The release workflow builds and tests the Swift package before tagging the
  release.
