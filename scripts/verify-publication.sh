#!/usr/bin/env bash
set -euo pipefail

if [[ "$HAS_NOTES" != true ]]; then
  echo "::error::Release notes are missing. Check the preparation job before publishing."
  exit 1
fi

if [[ -z "$VERSION" || "$VERSION" != "$REVIEWED_VERSION" ]]; then
  echo "::error::Check the changelog. Publishing $VERSION requires matching notes. Found $REVIEWED_VERSION."
  exit 1
fi

# A different change can land while the package builds.
main=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if [[ "$main" != "$GITHUB_SHA" ]]; then
  echo "::error::Main changed during the build. Wait for CI and start a new release."
  exit 1
fi
