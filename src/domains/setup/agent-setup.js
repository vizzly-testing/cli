import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileChange } from '../../shared/file-changes.js';
import { readOptionalFile } from '../../shared/files.js';
import {
  expandHomePath,
  getGlobalConfigDir,
} from '../../shared/global-config.js';
import {
  getPackageRoot,
  getPackageVersion,
} from '../../shared/package-info.js';

let sourcePath = path.join(getPackageRoot(), 'skills', 'vizzly');
let start = '<!-- vizzly-agent-guidance -->';
let end = '<!-- /vizzly-agent-guidance -->';

function agentSetupPaths(cwd, scope) {
  let isGlobal = scope === 'global';
  let root = isGlobal ? homedir() : cwd;
  let skillsOverride = isGlobal && process.env.VIZZLY_AGENT_SKILLS_DIR;
  let skillsPath = skillsOverride
    ? path.resolve(root, expandHomePath(skillsOverride))
    : path.join(root, '.agents', 'skills');
  return {
    targetPath: path.join(skillsPath, 'vizzly'),
    statePath: path.join(
      isGlobal ? getGlobalConfigDir() : path.join(root, '.vizzly'),
      'agent-guidance.json'
    ),
  };
}

export async function installedAgentSetups(cwd) {
  let installs = [];
  for (let scope of ['global', 'project']) {
    let paths = agentSetupPaths(cwd, scope);
    let installed = await readOptionalFile(
      path.join(paths.targetPath, 'SKILL.md')
    );
    if (installed === null) continue;
    let guidance = false;
    let args = ['--agent-skill'];
    if (scope === 'project') {
      let agents = await readOptionalFile(path.join(cwd, 'AGENTS.md'));
      guidance = Boolean(agents?.includes(start));
      args = guidance ? ['--agent-guidance'] : ['--agent-skill', 'project'];
    }
    installs.push({ ...paths, scope, guidance, args });
  }
  return installs;
}

let guidanceBlock = `${start}
## Visual testing with Vizzly

For user-facing changes, use the repo-local Vizzly skill at
\`.agents/skills/vizzly/SKILL.md\`.

- For local verification and flakes, run the affected existing tests with
  \`vizzly tdd run "<test command>" --no-open --json\` and inspect the saved
  comparisons with \`vizzly tdd screenshots\`.
- For cloud reviews, use the connected Vizzly MCP tools when available, or
  discover CLI requests with \`vizzly api schema --json\`.
- Open the current, baseline, and diff images when available.

Don't approve or reject changes, or replace baselines, unless the task asks
for it.
${end}
`;

function addGuidance(source) {
  let content = source || '';
  let starts = content.split(start).length - 1;
  let ends = content.split(end).length - 1;
  let begin = content.indexOf(start);
  let finish = content.indexOf(end);
  if (starts !== ends || starts > 1 || (starts && finish < begin)) {
    throw new Error(
      'Repair the incomplete or duplicate Vizzly guidance markers in AGENTS.md before running init.'
    );
  }
  if (starts) {
    return (
      content.slice(0, begin) +
      guidanceBlock.trimEnd() +
      content.slice(finish + end.length)
    );
  }
  return content.trim()
    ? `${content.trimEnd()}\n\n${guidanceBlock}`
    : guidanceBlock;
}

async function skillFiles(directory, prefix = '') {
  let files = [];
  let entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (let entry of entries) {
    let relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      files.push(
        ...(await skillFiles(path.join(directory, entry.name), relative))
      );
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

export async function bundledAgentSkill({ guidance = false } = {}) {
  let files = [];
  let hash = createHash('sha256');
  for (let filename of await skillFiles(sourcePath)) {
    let content = await readOptionalFile(path.join(sourcePath, filename));
    files.push({ filename, content });
    hash.update(JSON.stringify([filename.split(path.sep).join('/'), content]));
  }
  if (guidance) hash.update(guidanceBlock);
  return { files, version: hash.digest('hex') };
}

export async function planAgentSetup(cwd, { scope, guidance = false }) {
  if (!scope) return { changes: [] };
  let { targetPath, statePath } = agentSetupPaths(cwd, scope);
  let existing = await readOptionalFile(path.join(targetPath, 'SKILL.md'));
  let skillChanges = [];
  let bundled = await bundledAgentSkill({ guidance });
  for (let { filename, content } of bundled.files) {
    skillChanges.push(
      await fileChange(path.join(targetPath, filename), content)
    );
  }
  let skillStatus = 'installed';
  if (existing) skillStatus = skillChanges.some(Boolean) ? 'updated' : 'exists';
  let agentSkill = {
    status: skillStatus,
    scope,
    sourcePath,
    targetPath,
    version: bundled.version,
  };
  let changes = [...skillChanges];
  let agentGuidance;
  if (guidance) {
    let agentsPath = path.join(cwd, 'AGENTS.md');
    let before = await readOptionalFile(agentsPath);
    let after = addGuidance(before);
    changes.push(before === after ? null : { path: agentsPath, before, after });
    let status = 'exists';
    if (before !== after) {
      status = before === null ? 'created' : 'updated';
    }
    agentGuidance = { status, agentsPath };
  }
  let installedGuidance = {
    version: bundled.version,
    cliVersion: getPackageVersion(),
  };
  changes.push(
    await fileChange(
      statePath,
      `${JSON.stringify(installedGuidance, null, 2)}\n`
    )
  );
  return { changes: changes.filter(Boolean), agentSkill, agentGuidance };
}
