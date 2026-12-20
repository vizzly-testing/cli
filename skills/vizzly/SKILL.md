---
name: vizzly
description: Run Vizzly TDD, stabilize flaky screenshots, verify UI changes, review cloud comparisons, or change Vizzly capture and CI. Use for Vizzly, Honeydiff, screenshot baselines, or a repo's existing Vizzly workflow.
---

# Vizzly

Use Vizzly as evidence for user-facing changes. Keep the repository's existing
test workflow in charge of how the UI is exercised.

## Choose the evidence

- For local verification or flaky captures, wrap the smallest existing test
  command that produces the affected screenshots with
  `vizzly tdd run "<test command>" --no-open --json`. Run it from the checkout
  that owns the Vizzly workflow. Use the runner's file or test filter and keep
  its usual app setup and fixtures. See [Local TDD](references/local-tdd.md) for
  the repeat-run loop and baseline behavior.
- For a saved local run, start with `vizzly tdd screenshots list --json`.
  Inspect a variant with `vizzly tdd screenshots show <id> --image all --json`.
  Rerun the relevant tests if the report's source or freshness is unclear.
- For a cloud build or comparison, use the connected Vizzly MCP tools when they
  are available. Use `vizzly api schema --json` for CLI discovery when the
  connection or operation is unavailable. See
  [Cloud evidence](references/cli-context.md) for access, pagination, and images.

Use the repository's installed CLI and package-manager invocation. Check that
CLI's `--help` if a command is missing. Keep working with local TDD when cloud
access is unavailable and the task calls for local verification.

Resolve linked references from the directory containing this `SKILL.md`.

## Guardrails

- Open the current, baseline, and diff images when available. Report the
  screenshot variant, what you observed, and which images you opened. If you
  could only inspect metadata, say so.
- Do not approve, reject, comment on, publish, or replace evidence unless the
  task explicitly asks for that mutation.
- Keep existing credentials and configuration. Only set up or reconnect when
  that work is in scope. Never print or persist a token.
- Preserve thresholds, cluster sizes, signature properties, and other capture
  settings unless repeated evidence justifies a change.
- Prefer deterministic fixtures and existing user journeys over hiding a diff
  with broader tolerances or a new screenshot-only test.

## Load A Reference When Needed

- [SDK capture](references/sdks.md): add or change screenshot capture code.
- [Dynamic content](references/dynamic-content.md): investigate unstable
  content and screenshot-specific tolerances.
- [CI](references/ci.md): run visual tests with committed config and CI secrets.
