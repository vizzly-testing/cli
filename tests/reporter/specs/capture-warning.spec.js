import { reportFixture } from '../support/report-data.js';
import { expect, test } from '../support/reporter-test.js';

test.use({ reportData: reportFixture('empty-state') });

test('shows missed captures live and after reopening the dashboard', async ({
  page,
  reporter,
}) => {
  let connected = page.waitForResponse(
    response => response.url() === `${reporter.url}/api/events` && response.ok()
  );
  await page.goto(reporter.url);
  await connected;
  await expect(page.getByText('No Screenshots Yet')).toBeVisible();
  let alert = page.getByRole('alert');
  await expect(alert).toHaveCount(0);

  let response = await page.request.post(`${reporter.url}/screenshot`, {
    data: { name: 'legacy' },
  });
  expect(response.status()).toBe(401);
  await expect(alert).toContainText('Screenshot capture incomplete');
  await expect(alert).toContainText(/update.*SDK/i);
  await expect(alert).toContainText(/rerun/i);
  await expect(page.getByText('No Screenshots Yet')).toHaveCount(0);

  await page.reload();
  await expect(alert).toContainText('Screenshot capture incomplete');
  expect((await reporter.readReport()).comparisons).toEqual([]);

  // A current SDK in the same session can still deliver usable screenshots.
  let image = await page.screenshot();
  let accepted = await page.request.post(`${reporter.url}/screenshot`, {
    headers: { 'x-vizzly-capture': reporter.captureToken },
    data: {
      name: 'current-client',
      type: 'base64',
      image: image.toString('base64'),
    },
  });
  expect(accepted.ok()).toBe(true);
  await expect(
    page.getByText('current-client', { exact: true }).first()
  ).toBeVisible();
  await expect(alert).toContainText('Screenshot capture incomplete');
});
