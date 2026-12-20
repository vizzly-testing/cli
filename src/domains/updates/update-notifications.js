import path from 'node:path';
import {
  applyChanges,
  fileChange,
  preflightChanges,
} from '../../shared/file-changes.js';
import { readOptionalFile } from '../../shared/files.js';
import { getGlobalConfigDir } from '../../shared/global-config.js';
import * as output from '../../shared/output.js';
import {
  getPackageName,
  getPackageVersion,
} from '../../shared/package-info.js';
import { createPrompts } from '../../shared/terminal-prompts.js';
import {
  bundledAgentSkill,
  installedAgentSetups,
  planAgentSetup,
} from '../setup/agent-setup.js';
import { findCliUpdatePlan, runUpdateProcess } from './cli-update.js';

let day = 24 * 60 * 60 * 1000;

async function readState(filename) {
  try {
    let state = JSON.parse(await readOptionalFile(filename));
    return state && typeof state === 'object' && !Array.isArray(state)
      ? state
      : {};
  } catch {
    return {};
  }
}

async function stateChange(filename, state) {
  return fileChange(filename, `${JSON.stringify(state, null, 2)}\n`);
}

// The registry's latest tag contains stable releases. Never suggest a downgrade
// or a prerelease, even when an unexpected registry response is cached.
export function isNewerStableVersion(candidate, current) {
  let latest = /^(\d+)\.(\d+)\.(\d+)$/.exec(candidate);
  let installed = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(
    current
  );
  if (!latest || !installed) return false;
  for (let index = 1; index <= 3; index++) {
    let difference = Number(latest[index]) - Number(installed[index]);
    if (difference) return difference > 0;
  }
  return Boolean(installed[4]);
}

export async function checkForUpdate() {
  try {
    let filename = path.join(getGlobalConfigDir(), 'updates.json');
    let response = await fetch(
      `https://registry.npmjs.org/${encodeURIComponent(getPackageName())}/latest`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!response.ok) return;
    let { version } = await response.json();
    if (!/^\d+\.\d+\.\d+$/.test(version)) return;
    // Keep notice history saved while the network request was in flight.
    let state = await readState(filename);
    await applyChanges([
      await stateChange(filename, { ...state, latestVersion: version }),
    ]);
  } catch {
    // Update checks never affect the command being run.
  }
}

async function offerUpdate(
  cwd,
  { cliVersion, upgradeSkills, guidanceUpdates }
) {
  if (!process.stdin.isTTY) return;
  let cliPlan = cliVersion ? await findCliUpdatePlan(cwd, cliVersion) : null;
  let refreshes = cliPlan ? upgradeSkills : guidanceUpdates;
  if (!cliPlan && !refreshes.length) return;
  let updatedCli;
  try {
    let changes = [];
    if (cliPlan) {
      output.printErr(
        `  Apply: ${cliPlan.command} ${cliPlan.args.join(' ')} (in ${cliPlan.cwd})`
      );
    } else {
      for (let install of refreshes) {
        let plan = await planAgentSetup(cwd, install);
        changes.push(...plan.changes);
      }
      await preflightChanges(changes);
    }
    for (let { args, scope, guidance } of refreshes) {
      output.printErr(
        `  Refresh: vizzly init ${args.join(' ')} (replaces ${scope} skill files${guidance ? ' and the Vizzly AGENTS.md note' : ''})`
      );
    }
    if (!(await confirmUpdate())) return;
    if (cliPlan) {
      await runUpdateProcess(cliPlan.command, cliPlan.args, cliPlan.cwd);
      updatedCli = cliPlan.cliPath;
      for (let { args } of refreshes) {
        await runUpdateProcess(
          process.execPath,
          [cliPlan.cliPath, 'init', ...args, '--no-update-notifier'],
          cwd
        );
      }
    } else {
      await applyChanges(changes);
    }
    output.printErr('  Vizzly update applied.');
  } catch (error) {
    if (error.code !== 'PROMPT_CANCELLED')
      output.printErr(`  Could not apply the Vizzly update: ${error.message}`);
  }
  return updatedCli;
}

async function confirmUpdate() {
  let prompts = createPrompts();
  try {
    return await prompts.confirm('Apply available Vizzly updates now?');
  } finally {
    prompts.close();
  }
}

async function planGuidanceNotice(install, state) {
  let { version, files } = await bundledAgentSkill(install);
  if (!state.version) {
    let contents = await Promise.all(
      files.map(({ filename }) =>
        readOptionalFile(path.join(install.targetPath, filename))
      )
    );
    if (files.every(({ content }, index) => content === contents[index]))
      state.version = version;
  }
  if (state.version === version || state.notifiedVersion === version)
    return null;

  return {
    message: `Vizzly agent guidance has an update (${install.scope}). Run vizzly init ${install.args.join(' ')} to refresh it.`,
    change: await stateChange(install.statePath, {
      ...state,
      notifiedVersion: version,
    }),
  };
}

export async function notifyUpdates(options = {}) {
  if (
    options.updateNotifier === false ||
    options.json ||
    output.isJson() ||
    !process.stderr.isTTY ||
    !process.stdout.isTTY ||
    process.env.CI ||
    'NO_UPDATE_NOTIFIER' in process.env ||
    'VIZZLY_NO_UPDATE_NOTIFIER' in process.env ||
    !['info', 'debug'].includes(output.getLogLevel())
  )
    return;

  try {
    let cwd = process.cwd();
    let filename = path.join(getGlobalConfigDir(), 'updates.json');
    let state = await readState(filename);
    let messages = [];
    let available = { upgradeSkills: [], guidanceUpdates: [] };
    let changes = [];
    let cliVersion = getPackageVersion();
    if (
      isNewerStableVersion(state.latestVersion, cliVersion) &&
      state.notifiedCliVersion !== state.latestVersion
    ) {
      messages.push(
        `Vizzly ${state.latestVersion} is available (installed: ${cliVersion}). Update ${getPackageName()} with the package manager that installed it.`
      );
      state.notifiedCliVersion = state.latestVersion;
      available.cliVersion = state.latestVersion;
    }

    for (let install of await installedAgentSetups(cwd)) {
      let installed = await readState(install.statePath);
      if (
        available.cliVersion &&
        !isNewerStableVersion(installed.cliVersion, available.cliVersion)
      ) {
        available.upgradeSkills.push(install);
      }
      if (isNewerStableVersion(installed.cliVersion, cliVersion)) continue;
      let guidanceNotice = await planGuidanceNotice(install, installed);
      if (!guidanceNotice) continue;
      messages.push(guidanceNotice.message);
      available.guidanceUpdates.push(install);
      changes.push(guidanceNotice.change);
    }

    let checkDue =
      !Number.isFinite(state.lastCheckedAt) ||
      state.lastCheckedAt > Date.now() ||
      Date.now() - state.lastCheckedAt >= day;
    if (checkDue) state.lastCheckedAt = Date.now();
    // If state cannot be saved, stay quiet instead of repeating a notice on
    // every invocation. Setup's file preflight also protects against symlinks.
    await applyChanges([...changes, await stateChange(filename, state)]);
    for (let message of messages) output.printErr(`  ${message}`);
    let check = checkDue ? checkForUpdate() : undefined;
    let updatedCli = await offerUpdate(cwd, available);
    return { check, updatedCli };
  } catch {
    // Missing, malformed, or unwritable metadata must not break CLI commands.
  }
}
