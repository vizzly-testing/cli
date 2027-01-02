// Test tools and browsers don't need the CLI's cloud or local credentials.
export function captureProcessEnv(baseEnv = process.env) {
  let env = { ...baseEnv };
  for (let key of Object.keys(env)) {
    if (
      /^(?:TEST_RUNNER_|SIMCTL_CHILD_)?VIZZLY_(?:TOKEN|API_KEY|CAPTURE_TOKEN|SERVER_URL)$/i.test(
        key
      )
    )
      delete env[key];
  }
  return env;
}
