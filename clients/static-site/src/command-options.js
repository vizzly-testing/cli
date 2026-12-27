export function configureStaticSiteCommand(command) {
  return command
    .argument('<path>', 'Static site build directory')
    .description(
      'Capture screenshots from static site build (Gatsby, Astro, Jekyll, Next.js, etc.)'
    )
    .option(
      '--viewports <list>',
      'Comma-separated viewport definitions (name:WxH)'
    )
    .option(
      '--concurrency <n>',
      'Number of parallel pages to process',
      parseInt
    )
    .option('--include <pattern>', 'Include page pattern (glob)')
    .option('--exclude <pattern>', 'Exclude page pattern (glob)')
    .option(
      '--browser <type>',
      'Browser to use: chromium, firefox, webkit (default: chromium)'
    )
    .option('--browser-args <args>', 'Additional browser arguments')
    .option('--headless', 'Run browser in headless mode')
    .option('--no-headless', 'Run browser with a visible window')
    .option('--full-page', 'Capture full page screenshots')
    .option('--no-full-page', 'Capture viewport-only screenshots')
    .option(
      '--timeout <ms>',
      'Screenshot timeout in milliseconds (default: 45000)',
      parseInt
    )
    .option(
      '--request-timeout <ms>',
      'Vizzly screenshot request timeout in milliseconds',
      parseInt
    )
    .option('--dry-run', 'List pages locally using data-only configuration')
    .option('--use-sitemap', 'Use sitemap.xml for page discovery')
    .option('--no-use-sitemap', 'Disable sitemap.xml page discovery')
    .option(
      '--sitemap-path <path>',
      'Path to sitemap.xml relative to build directory'
    );
}
