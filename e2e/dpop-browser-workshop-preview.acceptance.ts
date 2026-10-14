import { expect, test } from '@playwright/test';
import { startCookieAuthFixture } from './fixtures/cookie-auth-server';
import { skipUnavailableCloudWebkit } from './fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('DPoP');

const previewPath = '/workshop/api/registry/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc/preview';
for (const transport of ['cookie', 'dpop'] as const) {
  test(`Workshop protected preview shares ${transport} login and rejects stale content after logout`, async ({ context, page }) => {
    const fixture = await startCookieAuthFixture(true, { consumer: 'workshop', workshopReact: true, cookieAvailable: transport === 'cookie' });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(() => {
      Object.defineProperty(Document.prototype, 'hasStorageAccess', { configurable: true, value: undefined });
      Object.defineProperty(Document.prototype, 'requestStorageAccess', { configurable: true, value: undefined });
    });
    try {
      const anonymous = await context.request.get(`${fixture.authOrigin}${previewPath}`);
      expect(anonymous.status(), fixture.errors.join('\n')).toBe(401);
      await page.goto(`${transport === 'cookie' ? fixture.authOrigin : fixture.hostOrigin}/host`);
      const app = page.frameLocator('iframe[title="Wiki login"]');
      await app.getByRole('button', { name: 'Open settings', exact: true }).click();
      await app.getByRole('checkbox', { name: 'I have read and agree to', exact: true }).check();
      await app.getByRole('button', { name: "Sign in with Discord", exact: true }).click();
      const popupPromise = context.waitForEvent('page');
      await app.getByRole('button', { name: 'Continue Discord sign-in', exact: true }).click();
      const popup = await popupPromise;
      await popup.getByRole('link', { name: 'Authorize Discord', exact: true }).click();
      await expect(app.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
      await app.getByRole('button', { name: 'Close', exact: true }).click();
      await app.getByRole('button', { name: 'Preview content', exact: true }).click();
      const preview = app.frameLocator('iframe[title="Workshop preview"]');
      await expect(preview.getByRole('heading', { name: '云海访客', exact: true })).toBeVisible();
      await expect(preview.getByText('这是一段词条内容。', { exact: true })).toBeVisible();
      expect(fixture.evidence.filter(event => event.path === '/api/auth/discord/start')).toHaveLength(1);
      const success = fixture.evidence.find(event => event.path === previewPath && event.status === 200)!;
      expect(success).toBeTruthy();
      expect(success.authorization?.startsWith('DPoP ') ?? false).toBe(transport === 'dpop');
      expect(success.dpop !== undefined).toBe(transport === 'dpop');
      expect(success.responseBody).toContain('云海访客');
      // Hold a real authorized response, then log out through the other real
      // provider instance. BroadcastChannel/IndexedDB and request ownership must
      // prevent this late result from restoring protected content.
      fixture.holdNextPreview();
      const pendingRequest = page.waitForRequest(request => new URL(request.url()).pathname === previewPath);
      await app.getByRole('button', { name: 'Preview content', exact: true }).click();
      await expect.poll(fixture.previewWaiting).toBe(true);
      await app.getByRole('button', { name: 'Open settings', exact: true }).click();
      await app.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(app.getByRole('button', { name: "Sign in with Discord", exact: true })).toBeVisible();
      await app.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(preview.getByRole('heading', { name: "Sign in to continue previewing", exact: true })).toBeVisible();
      fixture.releasePreview();
      await expect.poll(fixture.previewWaiting).toBe(false);
      const lateResponse = await (await pendingRequest).response();
      if (lateResponse) await lateResponse.finished();
      await expect(preview.getByRole('heading', { name: '云海访客', exact: true })).toHaveCount(0);
      await expect(preview.getByRole('button', { name: "Sign in with Discord", exact: true })).toBeVisible();
      expect(fixture.evidence.filter(event => event.path === '/api/auth/discord/start')).toHaveLength(1);
      expect((await context.request.get(`${fixture.authOrigin}${previewPath}`)).status()).toBe(401);
      expect(errors).toEqual([]);
      expect(fixture.errors).toEqual([]);
    } finally { fixture.releasePreview(); await fixture.stop(); }
  });
}
