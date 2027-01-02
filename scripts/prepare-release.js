import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { checkReleaseRun, readReleaseNotes } from './release-checks.js';

let {
  GITHUB_REPOSITORY: repo,
  GITHUB_SHA: sha,
  GITHUB_OUTPUT: output,
  GITHUB_REF: ref,
} = process.env;
let project = process.argv[2];
function github(path) {
  return JSON.parse(
    execFileSync('gh', ['api', `repos/${repo}/${path}`], { encoding: 'utf8' })
  );
}

if (
  ref !== 'refs/heads/main' ||
  github('git/ref/heads/main').object.sha !== sha
) {
  throw new Error(
    'Run the release from the current main commit. Restart it if main has moved.'
  );
}
for (let workflow of ['ci.yml', 'sdk-e2e.yml']) {
  let query = `branch=main&event=push&head_sha=${sha}&per_page=1`;
  let { workflow_runs: runs } = github(
    `actions/workflows/${workflow}/runs?${query}`
  );
  checkReleaseRun(workflow, runs[0], sha);
}

let path =
  project === 'cli' ? 'CHANGELOG.md' : `clients/${project}/CHANGELOG.md`;
let { version, notes } = readReleaseNotes(readFileSync(path, 'utf8'), project);
let delimiter = randomUUID();
appendFileSync(
  output,
  `version=${version}\nnotes<<${delimiter}\n${notes}\n${delimiter}\n`
);
console.log(
  `Checked CI, SDK captures and release notes for ${project} ${version} at ${sha}.`
);
