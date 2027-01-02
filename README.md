# Vizzly CLI

> Reviewed UI context for coding agents and teams

[![package version](https://img.shields.io/npm/v/@vizzly-testing/cli.svg)](https://www.npmjs.com/package/@vizzly-testing/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

<p align="center">
  <img src="./docs/assets/vizzly-mascot-inspector.png" alt="Vizzly bear inspecting a screenshot" width="220" />
</p>

Vizzly helps your team and coding agents see what the UI should look like,
what changed, and what was approved. It keeps screenshots, diffs, and review
decisions together so you can use that history the next time you change the UI.

## Get started

You need Node.js 22.18+ on Node 22, or Node.js 24+. From your test project:

```bash
pnpm add --save-dev @vizzly-testing/cli
pnpm exec vizzly init
```

The wizard creates a config and offers agent guidance and cloud linking.
It previews file changes before applying them. If Vizzly is already configured,
init leaves it alone. Edit the config directly to change your setup.

To create a small config and edit it yourself, use `pnpm exec vizzly init --quick`.
It keeps existing config and doesn't install dependencies or run tests.

Choose a Vizzly client for your test setup, then add screenshot capture.
This example uses Playwright with the Node.js client:

```javascript
import { test } from '@playwright/test';
import { vizzlyScreenshot } from '@vizzly-testing/cli/client';

test('homepage looks correct', async ({ page }) => {
  await page.goto('/');
  await vizzlyScreenshot('homepage', await page.screenshot());
});
```

The client runs in Node.js and works with any Node-based test runner. You can
also pass a file path:

```javascript
await vizzlyScreenshot('homepage', './screenshots/homepage.png');
```

### Run Vizzly safely

Use a trusted checkout. JavaScript and TypeScript config files, plugins, and
test commands run with your account's permissions. Run untrusted changes on
isolated runners without credentials. Keep `.vizzly/` and its contents as
ordinary directories and files. Linked paths can cause writes to fail.

For a custom API host, export `VIZZLY_API_URL` in the shell or CI job that
starts Vizzly. Set `VIZZLY_HOME`, `VIZZLY_AUTH_STORAGE`, and `VIZZLY_SERVER_URL`
there too if you use them. Vizzly ignores those settings in project `.env`
files. Tests launched by `vizzly run` connect to the local server and no
longer inherit `VIZZLY_TOKEN` or `VIZZLY_API_KEY` from the CLI.

### Upgrading to CLI 0.42.0

Upgrade the CLI and the SDKs your tests use together. If the versions don't
match, your tests can pass with zero screenshots. The CLI handles local
authentication for you. Leave `VIZZLY_TOKEN` alone.

1. Stop your test watchers and any running server with `pnpm exec vizzly tdd stop`.
2. Run `pnpm add -D @vizzly-testing/cli@0.42.0` in the project that runs your
   tests. This updates both `/client` and `/sdk`. If you use a plugin, add its
   package from the table to the same command.
3. Commit the updated lockfiles. Restart your test runner and any TDD server,
   then check that a screenshot you recognize shows up in the dashboard.

| If you use | Update this too |
| --- | --- |
| Vitest | `@vizzly-testing/vitest@0.3.0` |
| Ember | `@vizzly-testing/ember@0.2.0` |
| Storybook | `@vizzly-testing/storybook@0.9.0` |
| Static sites | `@vizzly-testing/static-site@0.4.0` |
| Ruby | Set `gem 'vizzly', '~> 0.4.0'` in your Gemfile and run `bundle update vizzly`. |
| Swift and XCTest | Choose Exact Version `0.1.4` in Xcode and rebuild your tests. |
| SwiftUI previews | Use Swift package `0.1.4` and `@vizzly-testing/swift@0.1.4`. |

### Screenshot capture incomplete

If you see this warning, check the SDK installed in the test project. An
updated global CLI won't update the copy your tests load. With CLI 0.41.1,
the new SDK warns and skips capture. That CLI can still report success.

For a background server, check the dashboard or run `pnpm exec vizzly tdd status`.
In [JSON output](docs/json-output.md), `captureWarning.rejected` counts
rejected requests. Some older SDKs stop after one rejection, so more than
one screenshot may be missing.

### Review locally

Start the local TDD server, then run your tests in another terminal:

```bash
pnpm exec vizzly tdd start --open
pnpm test -- --watch # Replace this with your test command
```

The dashboard shows screenshots and diffs as they arrive. Accept or reject
changes there. If the default port is busy, use the printed port with
`pnpm exec vizzly tdd status --port <port>` or
`pnpm exec vizzly tdd stop --port <port>`.

For a single run:

```bash
pnpm exec vizzly tdd run "pnpm test" --no-open
```

Review data goes in `.vizzly/`. When the run captures screenshots, it also
creates `.vizzly/report/index.html`. Omit `--no-open` to open the report.
If the configured port is busy, `tdd run` picks an available one. An explicit
`--port` uses only that port.

### Review in the cloud

Sign in to discover projects and read their builds from any directory:

```bash
pnpm exec vizzly login
pnpm exec vizzly orgs
pnpm exec vizzly projects --org your-org
pnpm exec vizzly builds --project your-project --org your-org
```

Browsing doesn't change your checkout's upload destination. When you're ready
to upload, choose a project interactively or supply its qualified name:

```bash
pnpm exec vizzly project link
# Or: pnpm exec vizzly project link your-org/your-project
pnpm exec vizzly project status
pnpm exec vizzly run "pnpm test"
```

`vizzly login` opens browser consent so you can choose read, build/upload, review,
and comment permissions. Your login can perform those actions within your current
project access. Linking saves the destination in your checkout; it does not issue
another credential. Replace `"pnpm test"` with your test command.

If you linked with an older CLI, run `project link` once in each repository to
save its project selection. Handwritten config may need a manual edit; the
command prints what to add. Explicit `--token` and `VIZZLY_TOKEN` still work.
Before an upload, Vizzly checks the token's project and shows the destination.
If it conflicts with your checkout's configured project, fix the binding or
remove the token override before uploading.

An explicit token can expose fewer projects than your user account. Use
`--auth user` to browse with your saved login while keeping that upload token:

```bash
pnpm exec vizzly projects --auth user
pnpm exec vizzly builds --auth user --project another-project --org another-org
```

Cloud read commands accept `--auth auto|user|token`. The default, `auto`, uses
an explicit flag, environment, or config token first, then your saved login,
then the checkout's linked credential. `user` selects only your saved login;
`token` selects only an upload or explicit API credential. `--token` and
`--auth user` cannot be combined. Your saved login works for uploads too; explicit
project credentials remain available for CI.

Lists show a page of accessible results and tell you how to fetch the next one.
Use `--limit` and `--offset` for scripts; JSON keeps paging details under
`pagination`. `orgs` and `projects` also report the credential source under `auth`.
A project token can see only its own project. Organization/project discovery
now honors explicit token settings consistently with other cloud reads.

Vizzly refreshes an expired or nearly expired selected login automatically.
If the saved session is rejected, run `vizzly login` and retry your command.
A definite rejected refresh preserves your saved credentials. If a refresh may have
completed but its response was lost, the CLI requires a new login rather than
reusing a possibly consumed refresh token.
Submitted API writes are never automatically replayed after an auth failure.

Use `vizzly whoami` to see the selected API origin and granted permissions. For a
restricted session, use `vizzly login --scopes read` or
`vizzly login --scopes "read builds:write"`, then confirm the selection in your
browser. `--no-browser` prints the authorization URL for remote terminals. Missing
permissions produce `INSUFFICIENT_SCOPE` with an action to authorize the needed
scope; they do not trigger repeated refreshes or switch identities.

User sessions are isolated by API origin and stored in the system credential store
when available, with an owner-only file fallback. Custom `VIZZLY_HOME` directories
use isolated files by default. Concurrent CLI processes coordinate refresh, and
long-running commands renew again as later access tokens expire. Existing generic
login credentials require fresh browser consent.

To upload screenshots you already have:

```bash
pnpm exec vizzly upload ./screenshots
```

### Run in CI

Store a project token as a CI secret and pass it as `VIZZLY_TOKEN`. Add `--wait`
when you want CI to wait for comparison results and fail on visual differences:

```bash
export VIZZLY_TOKEN=your-project-token
pnpm exec vizzly run "pnpm test" --wait
```

With `--wait`, failed comparisons make the command exit with code `1`.

## Screenshot options

```javascript
let screenshot = await page.screenshot({ fullPage: true });
await vizzlyScreenshot('checkout', screenshot, {
  threshold: 2,
  minClusterSize: 4,
  fullPage: true,
  requestTimeout: 5000,
  properties: { theme: 'dark', locale: 'en-US' },
});
```

Put details like theme or locale in `properties` for baseline grouping and
filtering. Vizzly keeps these separate from screenshot options and reads image
dimensions from the screenshot. For local baseline matching, list custom keys
in `signatureProperties`. For cloud builds, set matching properties in your
Vizzly project settings. Common top-level options are
`threshold`, `minClusterSize`, `fullPage`, `requestTimeout`, and `buildId`.

For setup help, see the [Storybook](clients/storybook/README.md),
[static site](clients/static-site/README.md), [Vitest](clients/vitest/README.md),
and [Ember](clients/ember/README.md) guides. There are also
[Ruby](clients/ruby/README.md) and [Swift](clients/swift/README.md) SDKs.

## Configuration

`vizzly init --quick` creates a config with commented examples. Put settings
there when you want to change a default, or write `vizzly.config.js` yourself:

```javascript
export default {
  comparison: {
    threshold: 2, // CIEDE2000 Delta E color tolerance.
  },
};
```

Cloud comparisons use your project's settings unless you override them in
config, environment variables, or command options. Local comparisons use the
CLI defaults.

Existing config is kept, including TypeScript, rc files, and `package.json`.
Use `--config <path>` to choose a config or a new destination. `--force`
replaces the selected config; in `package.json`, it replaces only `vizzly`.

For TypeScript, use `vizzly.config.ts`. Node strips the types, so you don't need
a separate compiler. Use `import type` for types and include extensions in local
imports, like `./helpers.ts`. Enums, namespaces with runtime code, constructor
parameter properties, and `tsconfig.json` path aliases won't work in the config
or files it imports.

### Coding agents and scripts

Install the Vizzly skill once for all projects on your account:

```bash
pnpm exec vizzly init --agent-skill
```

Vizzly ships one [open Agent Skill](https://agentskills.io/specification).
The default install goes in `~/.agents/skills/vizzly`, which
[Codex](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills),
[Antigravity](https://antigravity.google/docs/skills/),
[Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md),
and [OpenCode](https://opencode.ai/docs/skills/) discover across projects.
Run the same command to refresh it from any project.

[Claude Code](https://code.claude.com/docs/en/skills#choose-where-skills-load)
discovers user skills in `~/.claude/skills`. It can use a symlink to the shared
`vizzly` directory there, or you can install the skill directly for Claude Code
with the [GitHub CLI skill installer](https://cli.github.com/manual/gh_skill_install):

```bash
gh skill install vizzly-testing/cli vizzly --agent claude-code --scope user
```

For another harness, choose its `--agent` value in `gh skill install`, or set
`VIZZLY_AGENT_SKILLS_DIR` to its user-level skills directory when running
`vizzly init --agent-skill`. Keep the entire `vizzly` directory together so
the references can load beside `SKILL.md`. For remote agents, make the skill
and the Vizzly CLI available in the environment that runs the agent.

To share a skill through version control, run this in your project:

```bash
pnpm exec vizzly init --agent-skill project
```

Use `--agent-guidance` to install the project copy and add a short `AGENTS.md`
note:

```bash
pnpm exec vizzly init --agent-guidance
```

The interactive wizard defaults to the user-level skill and also offers project
setup or skip. Use `--quick` for config-only setup, or combine it with
`--agent-skill` to create config and install the skill in one command.

Use `tdd screenshots` to read local results. For cloud results, check the API
schema to find the available requests:

```bash
pnpm exec vizzly tdd screenshots list --json
pnpm exec vizzly api schema --json
pnpm exec vizzly api schema sdk.listBuildScreenshots --json
```

The schema lists inputs, output fields, and how to fetch more results.
See the [JSON reference](docs/json-output.md) for output formats and scripts.

### Parallel CI and uploads

Vizzly reuses images it already has by SHA. Add `--upload-all` to send every
image. For parallel jobs, use the same ID for every shard and finalize it when
they all finish:

```bash
pnpm exec vizzly run "pnpm test" --parallel-id "$GITHUB_RUN_ID"
pnpm exec vizzly finalize "$GITHUB_RUN_ID"
```

Use `--batch-size` to set how many screenshots upload per request.
`--upload-timeout` limits how long `--wait` waits for build processing; it
doesn't set the HTTP upload timeout. You can also set
`--threshold` and `--min-cluster-size`. If CI has no cloud token,
`vizzly run --allow-no-token` lets your test command run without starting Vizzly.

## Commands

Use `pnpm exec vizzly --help` to see what's available in your project, or add
`--help` to a command for its options. These are the built-in commands; run them
with `pnpm exec` when Vizzly is installed locally.

<details>
<summary>Setup and accounts</summary>

| Command | What it does |
| --- | --- |
| `vizzly init` | Walk through setup. Use `--quick` to create config without questions. |
| `vizzly config [key]` | Show your current config. |
| `vizzly project link [org/project]` | Choose this checkout's upload project; omit the name for a picker. |
| `vizzly project status` | Show the configured and effective upload destinations. |
| `vizzly orgs` | List your organizations. |
| `vizzly projects` | List projects you can access. |
| `vizzly login` | Sign in through the browser. |
| `vizzly logout` | Clear your saved login. |
| `vizzly whoami` | Check your account and authentication status. |
| `vizzly doctor` | Check your setup. |

</details>

<details>
<summary>Local review</summary>

| Command | What it does |
| --- | --- |
| `vizzly tdd start` | Start the local server and dashboard. |
| `vizzly tdd status` | Check this project's local server. |
| `vizzly tdd list` | List running local servers. |
| `vizzly tdd stop` | Stop this project's local server. |
| `vizzly tdd run "command"` | Run tests once and save local review data. |
| `vizzly tdd screenshots list` | List captures from the latest local run. |
| `vizzly tdd screenshots latest [name]` | Print the latest capture's image path. |
| `vizzly tdd screenshots show <id-or-name>` | Show local capture details and the current image path. |
| `vizzly tdd screenshots accept <id-or-name>` | Save a local capture as its baseline. |
| `vizzly baselines` | List local baselines, or inspect one with `--info <name>`. |

</details>

<details>
<summary>Cloud builds</summary>

| Command | What it does |
| --- | --- |
| `vizzly run "command"` | Run tests and upload for cloud review. |
| `vizzly upload <dir>` | Upload screenshots. |
| `vizzly finalize <parallel-id>` | Finish a cloud build after all shards complete. |
| `vizzly preview <path>` | Upload a static preview for a cloud build; private projects need `--public-link`. |
| `vizzly status <build-id>` | Check cloud build status. |
| `vizzly builds` | List builds, or fetch one with `--build <id>`. |
| `vizzly comparisons --build <build-id>` | List a build's comparisons; also supports `--id` or `--name` queries. |

</details>

<details>
<summary>Review decisions</summary>

| Command | What it does |
| --- | --- |
| `vizzly approve <comparison-id>` | Approve a comparison. |
| `vizzly reject <comparison-id> --reason "message"` | Reject a comparison with a reason. |
| `vizzly comment <build-id> "message"` | Comment on a build. |

</details>

<details>
<summary>API</summary>

| Command | What it does |
| --- | --- |
| `vizzly api schema [operation-id]` | Discover cloud API requests, fields, and response formats. |
| `vizzly api <endpoint>` | Make API requests; use `--output <file>` for images. |

</details>

Installed plugins add commands such as `storybook`, `static-site`, and `previews`.
See their setup guides above for details.

## Contributing

Start in `src/domains/<domain>/` for CLI behavior or
`src/reporter/src/domains/<domain>/` for reporter UI. The
[architecture guide](docs/architecture.md) explains ownership, file roles, and
the shared runtime boundaries. Run `pnpm run check:architecture` when changing
source organization or imports.

## More

[Full docs](https://docs.vizzly.dev) ·
[Updating Vizzly](docs/updates.md) ·
[Report a bug or suggest a change](https://github.com/vizzly-testing/cli/issues)

PRs welcome. MIT licensed.
