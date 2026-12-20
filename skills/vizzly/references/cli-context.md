# Cloud evidence

## Use the existing connection

If the Vizzly MCP tools are available, use `inspect_build` for a supplied build
ID, `list_builds` to find a build, and `inspect_comparison` or
`view_comparison_image` for a capture. Follow the tools' current input schema
and pagination. For operations the MCP tools don't expose, use CLI discovery.

A connection configured in the host may be missing from the current session's
tool list. In that case, try the repo's CLI with its existing credentials. The
CLI's saved login and the host's MCP connection are separate. Check the tool
list and CLI login independently before changing either.

## Query the cloud API

Discover the requests supported by this server before choosing a path:

```bash
vizzly api schema --json
vizzly api schema <operation-id> --json
vizzly api schema <operation-id> -q view=fields --json
vizzly api schema <operation-id> -q view=response --json
```

Use the returned method, path, headers, parameters, and body with `vizzly api`.
Replace path placeholders with actual IDs. Include the API version header from
discovery; the CLI doesn't add it. Treat `example.argv` as an argument array,
not a shell script. API payloads are under `data.response`, inside the CLI's
`status: "data"` envelope. Check the exit code before consuming a result.

Useful operations to look for in the index:

| Evidence | Operation |
| --- | --- |
| Accessible projects | `sdk.listProjects` |
| Builds matching a project, branch, or environment | `sdk.listBuilds` |
| Processing progress and review outcome | `sdk.getBuildStatus` |
| All captures in a build | `sdk.listBuildScreenshots` |
| Current review state | `visualReview.show` |
| One capture's image | `sdk.getScreenshotImage` |
| Current, baseline, or diff image | `sdk.getComparisonImage` |
| Paged changed regions or full analysis | `sdk.getComparisonRegions`, `sdk.getComparisonAnalysis` |
| Review discussion | `sdk.listBuildComments`, `sdk.listScreenshotComments` |

These are discovery hints. Use the current index and each operation's contract
if a name, field, permission, or endpoint differs.

Use a build supplied by the task. Otherwise, find the project and a build whose
branch, commit, or pull request matches the work. Keep missing values unknown.
Build completion and review approval are separate facts.

List the build's screenshots before inspecting individual comparisons. A capture
can have a null `comparison_id` while processing, or after a failure. Use the
screenshot's own image request when there is no comparison; never put `null` or
`undefined` into a comparison path.

When auditing several builds, match the same screenshot name and capture variant
across builds using the signature properties or browser and viewport. Comparison
IDs belong to individual results. A screenshot flagged in both the candidate
and a reference build may have changed in different ways. Check baseline identity
and inspect the relevant images before attributing the change to the candidate.

The API returns one page per request. Follow that operation's page fields:
build lists use `meta`, screenshot lists use `page`, and region lists use cursors.
Keep filters and page size unchanged when continuing. Inspect the captures that
matter to the task; the first record isn't necessarily the most useful.

## Inspect images and details

For CLI API image requests, save each image with `--output <new-file>`.
Open current, baseline, and diff together when available. A new capture may have
no baseline; an identical capture may have no diff. Report which images you
actually inspected, and call a result metadata-only if no image could be opened.

Discover regions and analysis only when images don't answer the question:

```bash
vizzly api schema sdk.getComparisonRegions --json
vizzly api schema sdk.getComparisonAnalysis --json
```

Use `--output <new-file>` for full analysis. Compare measurements with the images;
don't infer a visual cause from percentages or region counts alone. An unavailable
analysis artifact doesn't mean the screenshot passed.

Export the full schema only when needed:

```bash
vizzly api schema --full --output <new-file> --json
```

## Credentials and authorized writes

Schema discovery works without login. Ordinary API reads need credentials for
the operation. `--auth user` selects the saved login; `--auth token` selects a
project token. Explicit flag/env/config credentials win in `auto` mode. Don't
combine `--auth user` with `--token`, change the upload binding to browse another
project, or print tokens. `vizzly whoami --json` reports granted scopes for the
saved login. If a sandboxed CLI check cannot read a saved login, retry the
read-only check with access to the host credential store when available. Report
the access failure if it persists. Start a login only when setup is in scope.

For an authorized review decision or comment, discover its schema:

```bash
vizzly api schema visualReview.comparison.decide --json
vizzly api schema visualReview.build.decide --json
vizzly api schema sdk.createScreenshotComment --json
vizzly api schema sdk.createBuildComment --json
```

Review writes require a user login with the operation's scope. Project tokens
can't approve, reject, or comment. Include `X-Organization` when the schema
requires it. Send the body with `-d @request.json` or `-d @-`.

Use a fresh UUID `commandId` for each intended action that supports it. Keep that
ID and the exact body for a retry of the same action. Writes aren't automatically
replayed. If the outcome is uncertain, read the review state before retrying;
reread on a conflict.

Review and comment POSTs disclose recognized agents automatically, including
requests made through `vizzly api`. Use `--via-agent <slug>` or `VIZZLY_VIA_AGENT`
to identify another agent or resolve conflicting markers. If you supply `via`
in the body, it must match the detected agent unless you choose an override.
The authenticated user stays the author; disclosure doesn't grant permission
or verify an agent's identity. Other API requests keep their supplied bodies.

Screenshot comments use the chosen layer's bitmap pixels from its top-left.
Current and diff use current-image pixels; baseline uses its own image, which
may have a different height. Use image dimensions rather than viewport size.
Replies inherit their thread's layer and location. Check the schema for region,
point, and reply fields instead of copying fields from a CLI shortcut.

For cloud capture, use the repository's existing `vizzly run` workflow and then
discover its results with `vizzly api schema`. See the [CI guide](ci.md#cloud-ci).
