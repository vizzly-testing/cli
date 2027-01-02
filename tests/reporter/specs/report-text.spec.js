import {
  generateStaticReport,
  getReportFileUrl,
} from '../../../src/domains/reports/report.service.js';
import { reportFixture } from '../support/report-data.js';
import { expect, test } from '../support/reporter-test.js';

let reportData = reportFixture();
let name = 'Checkout <em>draft</em> & "review"';
reportData.comparisons.find(item => item.status === 'failed').originalName =
  name;
test.use({ reportData });

test('shows screenshot names as text and keeps exported images readable', async ({
  page,
  reporter,
}) => {
  await page.goto(reporter.url);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();

  let report = await generateStaticReport(reporter.workingDir);
  expect(report.success, report.error).toBe(true);
  await page.goto(getReportFileUrl(report.reportPath));
  let summary = page.locator('summary').filter({ hasText: name });
  await expect(summary).toBeVisible();
  await expect(summary.locator('em')).toHaveCount(0);
  let thumbnail = summary.locator('img');
  await expect(thumbnail).toBeVisible();
  expect(await thumbnail.evaluate(image => image.naturalWidth)).toBeGreaterThan(
    0
  );
});
