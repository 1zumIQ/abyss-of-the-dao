import { expect, test } from '@playwright/test';

const workshopBaseURL = process.env.WORKSHOP_E2E_BASE_URL;

test.describe('Workshop administration browser boundary', () => {
  test.skip(!workshopBaseURL, 'Set WORKSHOP_E2E_BASE_URL to the running Workshop zone.');
  test.use(workshopBaseURL ? { baseURL: workshopBaseURL } : {});

  test('blocks framing and isolates the top-level administration link opener', async ({
    page,
    request,
  }) => {
    const response = await request.get('/workshop/admin/packages');
    expect(response.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(response.headers()['x-frame-options']).toBe('DENY');

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/workshop');
    const administrationLink = page.getByRole('link', {
      name: "Administration",
      exact: true,
    });
    await expect(administrationLink).toHaveAttribute('target', '_blank');
    await expect(administrationLink).toHaveAttribute('rel', 'noopener noreferrer');

    await page.evaluate(() => {
      const frame = document.createElement('iframe');
      frame.id = 'administration-frame-check';
      frame.src = '/workshop/admin/packages';
      document.body.append(frame);
    });
    await expect.poll(() => page.locator('#administration-frame-check').evaluate(
      (element) => {
        const frame = element as HTMLIFrameElement;
        try {
          void frame.contentWindow?.location.href;
          return false;
        } catch {
          return true;
        }
      },
    )).toBe(true);

    const popupPromise = page.waitForEvent('popup');
    await administrationLink.click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');

    expect(new URL(popup.url()).pathname).toBe('/workshop/admin/packages');
    expect(await popup.evaluate(() => window.opener === null)).toBe(true);
    expect(await popup.locator('body').innerText()).not.toBe('');
    await popup.close();
  });
});
