import path from 'node:path';
import { applyChanges } from '../../shared/file-changes.js';
import * as output from '../../shared/output.js';
import { createPrompts } from '../../shared/terminal-prompts.js';
import { discoverConfig } from '../config/config-discovery.js';
import { planConfig } from '../config/config-plan.js';
import { planAgentSetup } from './agent-setup.js';

async function guidedPlan(cwd, config, prompts) {
  output.hint(`Project: ${cwd}`);
  let scope = await promptAgentScope(prompts);
  let connectCloud = await prompts.confirm(
    'Connect this repository to a Vizzly Cloud project?'
  );
  let agents = await planAgentSetup(cwd, {
    scope,
    guidance: scope === 'project',
  });
  let changes = [planConfig(config), ...agents.changes];
  output.labelValue('Proposed changes', '');
  output.list(
    changes.map(change => {
      let relative = path.relative(cwd, change.path);
      return relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
        ? change.path
        : relative;
    })
  );
  if (connectCloud) {
    output.hint(
      'After local setup, sign in and choose an accessible cloud project.'
    );
    output.hint(
      'Local setup is saved first. If cloud linking fails, your local files stay in place.'
    );
  }
  if (!(await prompts.confirm('Apply this setup?', true))) {
    throw Object.assign(new Error('Setup cancelled.'), {
      code: 'INIT_CANCELLED',
    });
  }
  return { ...agents, changes, connectCloud };
}

async function promptAgentScope(prompts) {
  while (true) {
    let answer = await prompts.ask(
      'Install the Vizzly skill (global, project, or skip)?',
      'global'
    );
    if (answer === 'skip') return;
    if (['global', 'project'].includes(answer)) return answer;
    output.hint('Enter global, project, or skip.');
  }
}

function agentOptions(options) {
  if (options.agentGuidance) return { scope: 'project', guidance: true };
  if (options.skipAgentSkill || !options.agentSkill) return {};
  return { scope: options.agentSkill === 'project' ? 'project' : 'global' };
}

function showResult(result, json) {
  if (json) {
    output.data(result);
    return;
  }
  if (result.configPath) {
    output.complete(
      result.status === 'created'
        ? 'Config created'
        : 'Existing config preserved'
    );
    output.hint(result.configPath);
  }
  if (result.agentSkill)
    output.hint(
      `Vizzly ${result.agentSkill.scope} agent skill: ${result.agentSkill.status} (${result.agentSkill.targetPath})`
    );
  if (result.agentGuidance)
    output.hint(`AGENTS.md guidance: ${result.agentGuidance.status}`);
  if (result.cloud.error)
    output.warn(`Cloud linking failed: ${result.cloud.error}`);
  if (!result.configPath) return;
  if (result.status === 'skipped') {
    output.hint(
      'Edit this config to change your setup. Use --force to replace it.'
    );
  } else {
    output.hint('Edit this config for your project.');
    output.hint('Use a Vizzly client to add screenshot capture.');
  }
}

export async function init(options = {}, { connectProject } = {}) {
  output.configure({
    json: options.json || false,
    verbose: options.verbose,
    color: options.color,
  });
  let cwd = process.cwd();
  let explicitAgentOption =
    options.agentSkill || options.agentGuidance || options.skipAgentSkill;
  let quick = Boolean(options.quick || options.json || explicitAgentOption);
  let agents = agentOptions(options);
  let skillOnly =
    agents.scope &&
    !agents.guidance &&
    !options.quick &&
    !options.force &&
    !options.config;
  let config = skillOnly
    ? null
    : await discoverConfig({
        cwd,
        configPath: options.config,
        allowInvalid: options.force,
      });
  let initialized = config?.exists && !options.force;
  if (
    !initialized &&
    !quick &&
    (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI)
  ) {
    throw Object.assign(
      new Error(
        'Use vizzly init --quick to create config without a terminal, or run vizzly init interactively.'
      ),
      { code: 'INIT_INPUT_REQUIRED' }
    );
  }
  let mode = quick ? 'quick' : 'guided';
  let plan;
  let prompts;
  try {
    if (quick || initialized) {
      let configChange = config && !initialized ? planConfig(config) : null;
      plan = await planAgentSetup(cwd, agents);
      if (configChange) plan.changes.unshift(configChange);
    } else {
      output.header('init');
      prompts = createPrompts();
      plan = await guidedPlan(cwd, config, prompts);
    }
  } catch (error) {
    if (!['INIT_CANCELLED', 'PROMPT_CANCELLED'].includes(error.code))
      throw error;
    output.hint('Setup cancelled; no files changed.');
    return { status: 'cancelled', mode, exitCode: 130 };
  } finally {
    prompts?.close();
  }

  let changes = await applyChanges(plan.changes);
  let result = {
    status: skillOnly || initialized ? 'skipped' : 'created',
    ...(skillOnly ? { reason: 'agent_skill_only' } : {}),
    ...(initialized ? { reason: 'config_exists' } : {}),
    configPath: config?.configPath ?? null,
    mode,
    plugins: [],
    changes,
    cloud: { status: 'not_requested' },
    ...(plan.agentSkill ? { agentSkill: plan.agentSkill } : {}),
    ...(plan.agentGuidance ? { agentGuidance: plan.agentGuidance } : {}),
    exitCode: 0,
  };
  if (plan.connectCloud) {
    try {
      result.cloud = await connectProject(options);
    } catch (error) {
      result.cloud = {
        status: 'failed',
        error: error.message,
      };
    }
    if (result.cloud.status !== 'linked') result.exitCode = 1;
  }
  output.configure({ json: options.json || false });
  showResult(result, options.json);
  return result;
}
