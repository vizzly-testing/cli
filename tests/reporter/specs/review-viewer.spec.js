import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { comparisonIds, reviewFixture } from '../support/report-data.js';
import { expect, test } from '../support/reporter-test.js';

let { pricing: pricingId, checkout: checkoutId, new: newId } = comparisonIds;
test.use({ reportData: reviewFixture() });

test.describe('Review Viewer', () => {
  test('fit modes, actual size, and comparison modes render at the requested scale', async ({
    page,
    openReview,
    capture,
  }) => {
    await openReview();
    let canvas = page.getByTestId('screenshot-canvas');
    let current = canvas.getByRole('img', {
      name: 'pricing-page',
      exact: true,
    });
    let width = await current.evaluate(
      img => img.getBoundingClientRect().width
    );
    let availableWidth = await canvas.evaluate(
      element => element.clientWidth - 40
    );
    expect(Math.abs(width - availableWidth)).toBeLessThan(2);
    await page.getByRole('button', { name: 'Fit width', exact: true }).click();
    await page
      .getByRole('menuitemradio', { name: 'Fit to screen', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Fit screen', exact: true })
    ).toBeVisible();
    let bounds = await current.boundingBox();
    let canvasBounds = await canvas.boundingBox();
    expect(bounds.height).toBeLessThanOrEqual(canvasBounds.height - 39);
    await page.getByRole('button', { name: 'Fit screen', exact: true }).click();
    await page
      .getByRole('menuitemradio', { name: 'Actual size', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: '100%', exact: true })
    ).toBeVisible();
    expect(
      await current.evaluate(img => img.getBoundingClientRect().width)
    ).toBe(await current.evaluate(img => img.naturalWidth));
    await page.keyboard.press('9');
    await page.getByRole('radio', { name: 'Toggle', exact: true }).click();
    await expect(canvas.getByText('Showing Baseline')).toBeVisible();
    await page.getByRole('heading', { level: 1 }).click();
    await page.keyboard.press('Space');
    await page.keyboard.press('d');
    await expect(canvas.getByText('Showing Current')).toBeVisible();
    await page.getByRole('radio', { name: 'Slide', exact: true }).click();
    let slider = canvas.getByRole('slider');
    await expect(slider).toBeVisible();
    await slider.fill('75');
    await expect(canvas.getByText('75% current')).toBeVisible();
    await capture('review-slide');
    await page.getByRole('radio', { name: 'Overlay', exact: true }).click();
    await page.keyboard.down('b');
    await expect(canvas.getByText('Showing Baseline')).toBeVisible();
    await page.keyboard.up('b');
    await expect(canvas.getByText('Showing Baseline')).not.toBeVisible();
  });

  test('side by side compares both panes and pointer zoom keeps the clicked point in place', async ({
    page,
    openReview,
    capture,
  }) => {
    await openReview();
    let canvas = page.getByTestId('screenshot-canvas');
    let zoomButton = page.locator('.review-zoom-trigger');
    let pane = name =>
      canvas.locator(`[data-side-by-side-pane="${name}"] img`).first();
    let rectOf = locator =>
      locator.evaluate(element => {
        let { left, top, right, width, height } =
          element.getBoundingClientRect();
        return { left, top, right, width, height };
      });

    await page
      .getByRole('radio', { name: 'Side by side', exact: true })
      .click();
    await expect(
      page.getByRole('radio', { name: 'Side by side', exact: true })
    ).toBeChecked();
    await expect(canvas).toHaveAttribute('data-view-mode', 'side-by-side');
    await expect(pane('baseline')).toHaveAttribute('alt', 'Baseline');
    await expect(canvas.getByTestId('side-by-side-label')).toHaveText([
      'Baseline',
      'Current · changes',
    ]);
    await expect
      .poll(() => pane('baseline').evaluate(img => img.naturalWidth))
      .toBeGreaterThan(0);

    // Fit width covers both panes, top-aligned with a gap between them.
    await expect(zoomButton).toHaveText('Fit width');
    let canvasWidth = await canvas.evaluate(element => element.clientWidth);
    await expect
      .poll(async () => {
        let baseline = await rectOf(pane('baseline'));
        let current = await rectOf(pane('current'));
        return (
          baseline.right < current.left &&
          Math.abs(baseline.top - current.top) < 1 &&
          baseline.width + current.width <= canvasWidth - 40
        );
      })
      .toBe(true);
    await capture('review-side-by-side');

    // Clicking the current pane hides the diff overlay, as in Overlay mode.
    await pane('current').click();
    await expect(canvas.getByTestId('side-by-side-label').last()).toHaveText(
      'Current'
    );
    await expect(canvas.getByRole('img', { name: 'Diff' })).toHaveCount(0);

    // Double-click zooms to actual size around the pointer.
    let current = await rectOf(pane('current'));
    let canvasBox = await canvas.boundingBox();
    let point = {
      x: current.left + current.width / 2,
      y: canvasBox.y + canvasBox.height / 3,
    };
    let fraction = rect => ({
      x: (point.x - rect.left) / rect.width,
      y: (point.y - rect.top) / rect.height,
    });
    let before = fraction(current);
    await page.mouse.dblclick(point.x, point.y);
    await expect(zoomButton).toHaveText('100%');
    let zoomed = await rectOf(pane('current'));
    expect(zoomed.width).toBe(
      await pane('current').evaluate(img => img.naturalWidth)
    );
    expect(Math.abs(fraction(zoomed).x - before.x)).toBeLessThan(0.01);
    expect(Math.abs(fraction(zoomed).y - before.y)).toBeLessThan(0.01);
    expect(
      Math.abs((await rectOf(pane('baseline'))).width - zoomed.width)
    ).toBe(0);
    await capture('review-side-by-side-zoomed');

    // A plain wheel scrolls; ⌘/Ctrl + wheel zooms in around the pointer.
    await page.mouse.move(point.x, point.y);
    let scrollTop = await canvas.evaluate(element => element.scrollTop);
    await page.mouse.wheel(0, 30);
    await expect
      .poll(() => canvas.evaluate(element => element.scrollTop))
      .toBeGreaterThan(scrollTop);
    await expect(zoomButton).toHaveText('100%');
    await canvas.dispatchEvent('wheel', {
      clientX: point.x,
      clientY: point.y,
      deltaY: -30,
      ctrlKey: true,
    });
    await expect(zoomButton).toHaveText('135%');

    // The zoom menu explains the pointer gestures.
    await zoomButton.click();
    await expect(page.getByRole('menu')).toContainText(
      'Double-click the screenshot to zoom'
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // Double-clicking a zoomed view returns to the fitted view.
    await page.mouse.dblclick(point.x, point.y);
    await expect(zoomButton).toHaveText('Fit width');

    // T leaves side by side for Toggle, and 4 comes back.
    await page.getByRole('heading', { level: 1 }).click();
    await page.keyboard.press('Space');
    await page.keyboard.press('t');
    await expect(canvas.getByText('Showing Baseline')).toBeVisible();
    await page.keyboard.press('4');
    await expect(canvas).toHaveAttribute('data-view-mode', 'side-by-side');

    // A new screenshot has no baseline, so it shows the current image alone.
    await openReview(newId);
    await page.getByRole('heading', { level: 1 }).click();
    await page.keyboard.press('Space');
    await page.keyboard.press('4');
    await expect(canvas).toHaveAttribute('data-view-mode', 'overlay');
    await expect(canvas.getByTestId('side-by-side-label')).toHaveCount(0);
    await expect(canvas.getByRole('img')).toHaveCount(1);
  });

  test('keyboard decisions finish the queue and focused controls keep their Space behavior', async ({
    page,
    reporter,
    openReview,
    openQueue,
  }) => {
    await openReview();
    let queue = await openQueue();
    await page.getByRole('tab', { name: 'Queue', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(
      page.getByRole('tab', { name: 'Details', exact: true })
    ).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(
      page.getByRole('tab', { name: 'Queue', exact: true })
    ).toBeFocused();
    await queue
      .getByRole('button', { name: 'checkout-form', exact: true })
      .focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(new RegExp(`${checkoutId}$`));
    await expect(
      page.getByText('Review Mode', { exact: true })
    ).not.toBeVisible();
    await page
      .getByRole('button', { name: 'Close sidebar', exact: true })
      .click();
    await page.getByRole('heading', { level: 1 }).click();
    await page.keyboard.press('Space');
    await page.keyboard.press('r');
    await expect(page).toHaveURL(new RegExp(`${newId}$`));
    await page.keyboard.press('a');
    await expect(page).toHaveURL(new RegExp(`${pricingId}$`));
    await page.keyboard.press('a');
    await expect(page).toHaveURL(/pricing-page-chromium-1920x1080$/);
    await page.keyboard.press('a');
    await expect(page).toHaveURL(`${reporter.url}/`);
    expect(
      (await reporter.readReport()).comparisons.every(item =>
        ['passed', 'rejected'].includes(item.status)
      )
    ).toBe(true);
  });

  test('missing baseline images explain how to inspect the current capture', async ({
    page,
    reporter,
    openReview,
  }) => {
    let comparison = reporter.data.comparisons.find(
      item => item.id === pricingId
    );
    await rm(
      join(
        reporter.workingDir,
        '.vizzly',
        comparison.baseline.replace('/images/', '')
      )
    );
    await openReview();
    await page.getByRole('radio', { name: 'Toggle', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Baseline image unavailable'
    );
    await page
      .getByRole('radio', { name: 'Side by side', exact: true })
      .click();
    await expect(page.getByRole('alert')).toContainText(
      'Baseline image unavailable'
    );
    await expect(
      page
        .getByTestId('screenshot-canvas')
        .getByRole('img', { name: 'pricing-page', exact: true })
    ).toBeVisible();
    await page.getByRole('radio', { name: 'Overlay', exact: true }).click();
    await expect(page.getByRole('alert')).not.toBeVisible();
    await expect(
      page
        .getByTestId('screenshot-canvas')
        .getByRole('img', { name: 'pricing-page', exact: true })
    ).toBeVisible();
  });
});
