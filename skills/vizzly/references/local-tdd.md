# Local TDD

## Run the existing tests

Start with the smallest test selection that still captures the affected views.
Use the runner's existing file or test filter inside the quoted command. If the
CI script wraps the tests in `vizzly run`, find the test command inside that
wrapper and pass it to TDD. Keep the normal browser or simulator setup, fixture
database, app build, and other prerequisites for the selected tests.

```bash
vizzly tdd run "<focused test command>" --no-open --json
```

This starts and stops a local server and gives the child process its Vizzly
environment. Local runs work without cloud credentials. An explicit cloud
baseline download needs credentials and can replace local baseline data.

Read `data.summary`, `data.capture`, and `data.reportError` alongside the runner
output on stderr. Check that the expected screenshot variants were captured.
Leave `--fail-on-diff` off while collecting evidence so a diff at one capture
allows the test to reach later captures. The overall run can still exit nonzero
on visual differences. If the tests pass with zero captures, check the runner
filter, whether the test reached its capture call, and whether its worker
inherited `VIZZLY_SERVER_URL` and `VIZZLY_ENABLED`.

For an existing watch workflow, `vizzly tdd start --json` starts a background
server. Point the runner at its reported URL if the integration doesn't discover
it. Use the reported port with `vizzly tdd status --port <port> --json` and only
stop a server you started with `vizzly tdd stop --port <port> --json`.

## Check repeat-run stability

1. Use a disposable checkout with fresh `.vizzly/` data when you need to measure
   flakes against the current code. Run the focused command once on the same
   revision you want to test. In a fresh local run, Vizzly marks each first
   capture `new` and uses it to seed the local baseline automatically.
2. Run the same selection again with the same browser, viewport, and fixtures.
   Keep that baseline fixed. Confirm the same variants were captured and that
   the repeat compared them. `--set-baseline` overwrites baselines for captures
   in the run. Leave it off while measuring variation.
3. Inspect the reported diffs before changing the fixture or capture timing.
   Rerun the affected tests after a fix. If the fix intentionally changes how
   the view looks, inspect its diff against the original, then check repeatability
   with a fresh disposable baseline from the fixed revision.
4. Use the wider suite to confirm a focused fix when needed. Report how many
   runs and variants you checked, which differences remain, and any capture or
   runner errors. A pass means the images matched within the active Vizzly
   settings. Establish byte-for-byte equality separately if the task needs it.

## Inspect the saved comparisons

Run from the same directory as `tdd run`. The commands read the latest saved
report after the server exits. Record the Git revision alongside the summary and
copy any needed images before another run replaces its current images and diffs.

```bash
vizzly tdd screenshots list --json
vizzly tdd screenshots list --status failed --json
vizzly tdd screenshots list --status new --json
vizzly tdd screenshots list --status error --json
vizzly tdd screenshots show <comparison-id> --image all --json
vizzly tdd screenshots latest "<screenshot-name>" --json
```

Follow `hasNext` with the next `--page`, retaining the page size and status
filter. Use comparison IDs for names with multiple variants. `failed` means a
visual difference. `error` means comparison processing failed. `show` includes
saved analysis details when available. Use its image paths and `exists` flags
to open the current, baseline, and diff files. `latest` finds the newest capture,
optionally by exact name.

Use `vizzly baselines --json` to list local baseline files and metadata. When
the task calls for accepting a local change, use
`vizzly tdd screenshots accept <comparison-id> --json` to promote that capture
to its local baseline. This updates the saved comparison in the same checkout.
