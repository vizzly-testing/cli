# Publishing a CLI or SDK release

Write the release notes in your PR. Use `CHANGELOG.md` for the CLI or
`clients/<project>/CHANGELOG.md` for an SDK. Put the new version first.
Use a heading like `## [1.2.3] - 2027-01-02`, explain what changed and
what people need to do, then link the full comparison. For example,
`[Full changelog](https://github.com/vizzly-testing/cli/compare/v1.2.2...v1.2.3)`.
SDK tags include the project name on both sides, like
`vitest/v0.3.0...vitest/v0.3.1`. Include the advisory links for security fixes.

1. Merge the notes and code. Leave version bumps to the release workflow.
2. Wait for CI and SDK E2E Tests to pass on the current commit on main.
3. Start the package's release workflow on main. Choose the bump that
   matches the changelog entry. The workflow checks the version before
   it pushes or publishes anything.
4. Check the registry, tag and GitHub release. Wait for the new main commit
   to pass both workflows before starting the next package.

The CLI and SDKs share a queue. If main moves while a release waits or
builds, start a new dispatch after the new commit passes. Rerunning the
old dispatch keeps its original commit. If publishing already started,
check which steps finished before retrying. For Ruby, the workflow compares
the RubyGems download with the local gem before attaching it to the GitHub
release. If that check fails, verify the published gem before retrying.
Don't bump the version again just to recreate a missing release page.

## When an SDK test changes

Update that job's `EXPECTED_CAPTURES` in `.github/workflows/sdk-e2e.yml`
when you intentionally change the number of screenshots. Count requests,
including repeated names. Swift sends three screenshots across two names.
The cloud check counts both uploaded and reused images. Rejected captures,
missing results and incomplete runs fail the suite even if the tests exit zero.
