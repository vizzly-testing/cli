import { planStaticSite } from '../../../clients/static-site/src/dry-run.js';
import { readPlanningConfig } from '../config/config-discovery.js';

export async function staticSitePlanCommand(buildPath, options, output) {
  let { config, skippedExecutable } = await readPlanningConfig({
    configPath: options.config,
  });
  if (skippedExecutable) {
    output.warn(
      'Static-site dry run skipped executable config. Pass --config with a JSON or YAML file to include project settings.'
    );
  }
  await planStaticSite(buildPath, options, config, output);
}
