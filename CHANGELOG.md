# Vizzly CLI Changelog

## [0.42.0] - 2027-01-02

## Upgrade to 0.42.0

Update the CLI and the SDKs your tests use together. **Mixed versions can leave you with passing tests and no screenshots.** Local authentication happens automatically. Keep your existing `VIZZLY_TOKEN`.

1. Stop your test watchers and run `pnpm exec vizzly tdd stop` if you have a TDD server running.
2. Run `pnpm add -D @vizzly-testing/cli@0.42.0` in your test project. This updates the Node client and SDK, too. Check the [upgrade guide](https://github.com/vizzly-testing/cli/blob/v0.42.0/README.md#upgrading-to-cli-0420) for the matching plugin, Ruby and Swift versions.
3. Commit your lockfiles, restart the server and your tests, then check the screenshot count in the dashboard.

## What changed

- The SDK verifies the local server before sending screenshots. If the CLI rejects a capture from an older client, it marks the run incomplete and tells you what to update.
- The CLI checks the path before saving a build session. Keep `.vizzly` and `session.json` as a regular directory and file. If either was a symlink, check its destination and restore any overwritten file from a trusted copy.
- Test commands launched by `vizzly run` no longer inherit `VIZZLY_TOKEN` or `VIZZLY_API_KEY`. If you set `VIZZLY_HOME`, `VIZZLY_AUTH_STORAGE`, `VIZZLY_API_URL` or `VIZZLY_SERVER_URL` in a project `.env` file, move those settings to the shell or CI job that starts Vizzly.

## Security advisories

- [Build session writes](https://github.com/vizzly-testing/cli/security/advisories/GHSA-cxgw-w556-wf65)
- [Local screenshot verification](https://github.com/vizzly-testing/cli/security/advisories/GHSA-63c2-mphp-rg62)

[Full changelog](https://github.com/vizzly-testing/cli/compare/v0.41.1...v0.42.0)
