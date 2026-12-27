import { resolveStaticSiteConfig } from './config.js';
import { discoverPages } from './crawler.js';

export async function planStaticSite(
  buildPath,
  options,
  projectConfig,
  output
) {
  let config = resolveStaticSiteConfig(buildPath, options, projectConfig);
  let pages = await discoverPages(config.buildPath, config);
  output.info(
    `🔍 Dry run: Found ${pages.length} pages in ${config.buildPath}\n`
  );

  if (pages.length === 0) {
    output.warn('   No pages found matching your configuration.');
    return;
  }

  // Group by source for clarity
  let sitemapPages = pages.filter(p => p.source === 'sitemap');
  let htmlPages = pages.filter(p => p.source === 'html');

  if (sitemapPages.length > 0) {
    output.info(`   From sitemap (${sitemapPages.length}):`);
    for (let page of sitemapPages) {
      output.info(`     ${page.path}`);
    }
  }

  if (htmlPages.length > 0) {
    output.info(`   From HTML scan (${htmlPages.length}):`);
    for (let page of htmlPages) {
      output.info(`     ${page.path}`);
    }
  }

  // Show task count that would be generated
  let taskCount = pages.length * config.viewports.length;
  output.info('');
  output.info(`📸 Would capture ${taskCount} screenshots:`);
  output.info(
    `   ${pages.length} pages × ${config.viewports.length} viewports`
  );
  output.info(
    `   Viewports: ${config.viewports.map(v => `${v.name} (${v.width}×${v.height})`).join(', ')}`
  );
  output.info(`   Concurrency: ${config.concurrency} tabs`);
}
