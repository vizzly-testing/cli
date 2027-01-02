import { config, populate } from 'dotenv';

// A project's .env can supply application settings, but only the launching
// process should select credential storage, API hosts and CI output files.
let hostSettings = new Set([
  'GITHUB_ENV',
  'GITHUB_OUTPUT',
  'GITHUB_PATH',
  'GITHUB_STATE',
  'GITHUB_STEP_SUMMARY',
  'VIZZLY_HOME',
  'VIZZLY_AUTH_STORAGE',
  'VIZZLY_API_URL',
  'VIZZLY_SERVER_URL',
  'VIZZLY_CAPTURE_TOKEN',
  'TEST_RUNNER_VIZZLY_SERVER_URL',
  'SIMCTL_CHILD_VIZZLY_SERVER_URL',
  'TEST_RUNNER_VIZZLY_CAPTURE_TOKEN',
  'SIMCTL_CHILD_VIZZLY_CAPTURE_TOKEN',
  'HOME',
  'USERPROFILE',
  'SYSTEMROOT',
  'COMSPEC',
  'PATHEXT',
  'PATH',
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_EXTRA_CA_CERTS',
  'NODE_TLS_REJECT_UNAUTHORIZED',
]);

export function loadEnvironmentFile({ testProcess = false } = {}) {
  let quiet = process.env.DOTENV_QUIET ?? process.env.DOTENV_CONFIG_QUIET;
  let values = Object.create(null);
  config({ quiet: quiet ?? true, processEnv: values });
  for (let key of Object.keys(values)) {
    if (
      hostSettings.has(key.toUpperCase()) ||
      (testProcess &&
        /^(?:TEST_RUNNER_|SIMCTL_CHILD_)?VIZZLY_(TOKEN|API_KEY)$/i.test(key))
    )
      delete values[key];
  }
  populate(process.env, values);
}
