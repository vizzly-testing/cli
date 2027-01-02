# Publishing a CLI or SDK release

1. Add the release notes to `CHANGELOG.md` for the CLI or
   `clients/<project>/CHANGELOG.md` for an SDK. Use a heading like
   `## [1.2.3] - 2027-01-02`. Explain what changed, any upgrade steps,
   and link the full comparison and relevant advisories.
2. Merge the PR once CI, SDK unit tests and SDK E2E pass.
3. Run the package’s release workflow on `main`. Choose the bump that
   matches the changelog entry. The workflow handles the version bump,
   publishes the package and uses that entry for the GitHub release.
4. Check the registry, tag and GitHub release before releasing the next package.

Releases share a queue. Every push to `main` runs the full suite, including
version bumps. Keep `RELEASE_PAT` configured so release pushes trigger CI.
Publishing runs separately. If it stops partway through, check what shipped
before retrying.
