import { expect, test } from '@playwright/test';
import { messages } from '@daoyuan/workshop-client/shell/messages';
import { startCookieAuthFixture } from '../fixtures/cookie-auth-server';

for (const transport of ['cookie', 'dpop'] as const) {
  for (const entry of ['settings', 'inline', 'download'] as const) {
    test(`Workshop React shared login ${transport} from ${entry}`, async ({ context, page }) => {
      const fixture = await startCookieAuthFixture({
        consumer: 'workshop', workshopReact: true, cookieAvailable: transport === 'cookie',
      });
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      context.on('page', (opened) => opened.on('pageerror', (error) => pageErrors.push(error.message)));
      // Select a deterministic capability branch, while using native navigation,
      // Cookie storage, WebCrypto, IndexedDB and production OAuth handlers.
      await context.addInitScript(() => {
        Object.defineProperty(Document.prototype, 'hasStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(Document.prototype, 'requestStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });
      });
      try {
        // Same-site embeds prove Cookie availability on all engines. Cross-site
        // embeds plus denied probe writes prove automatic DPoP selection.
        await page.goto(`${transport === 'cookie' ? fixture.authOrigin : fixture.hostOrigin}/host`);
        const app = page.frameLocator('iframe[title="Wiki login"]');
        const entryButton = entry === 'settings' ? 'Open settings' : entry === 'inline' ? 'Show inline sign-in' : 'Download content';
        await app.getByRole('button', { name: entryButton, exact: true }).click();
        await app.getByRole('checkbox', { name: /I have read and agree to/u }).check();
        await app.getByRole('button', { name: messages.en['workshoploginaction.signInWithDiscord'], exact: true }).click();
        await expect(app.getByRole('button', { name: 'Continue sign-in', exact: true })).toBeVisible();
        // Cancel prepared login before navigation. Reusing the same entry must
        // require fresh consent and must not let the old attempt open a window.
        if (entry === 'inline') {
          await app.getByRole('button', { name: messages.en['workshoploginaction.cancelSignIn'], exact: true }).click();
        } else {
          await app.getByRole('button', { name: 'Close', exact: true }).click();
          await app.getByRole('button', { name: entryButton, exact: true }).click();
        }
        await expect(app.getByRole('checkbox', { name: /I have read and agree to/u })).not.toBeChecked();
        expect(context.pages()).toHaveLength(1);
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start')).toHaveLength(0);
        await app.getByRole('checkbox', { name: /I have read and agree to/u }).check();
        await app.getByRole('button', { name: messages.en['workshoploginaction.signInWithDiscord'], exact: true }).click();
        const opened = context.waitForEvent('page');
        await app.getByRole('button', { name: 'Continue sign-in', exact: true }).click();
        const popup = await opened;
        await popup.getByRole('link', { name: 'Authorize Discord', exact: true }).click();
        if (entry === 'settings') {
          await expect(app.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
          await app.getByRole('button', { name: 'Close', exact: true }).click();
        }
        await expect(app.getByRole('status', { name: 'Shared authentication state' })).toHaveText(transport === 'cookie' ? 'Cookie connected' : 'DPoP connected');
        if (entry !== 'download') await app.getByRole('button', { name: 'Download content', exact: true }).click();
        await expect(app.getByRole('status', { name: 'Download result' })).toHaveText('Resource response: 204');
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start'))
          .toEqual([expect.objectContaining({ method: 'GET' })]);
        expect(fixture.evidence.some((event) => event.path === '/api/auth/dpop/attempt')).toBe(transport === 'dpop');
        const resource = fixture.evidence.find((event) => event.path.endsWith('/artifact'))!;
        expect(resource.status).toBe(204);
        if (transport === 'dpop') {
          expect(resource.authorization).toMatch(/^DPoP /u);
          expect(resource.dpop).toBeTruthy();
          expect(resource.cookie).toBe('');
        } else {
          expect(resource.authorization).toBeUndefined();
          expect(resource.cookie).not.toBe('');
        }
        await page.reload();
        await expect(app.getByRole('status', { name: 'Shared authentication state' })).toHaveText(transport === 'cookie' ? 'Cookie connected' : 'DPoP connected');
        await app.getByRole('button', { name: 'Download content', exact: true }).click();
        await expect(app.getByRole('status', { name: 'Download result' })).toHaveText('Resource response: 204');
        await app.getByRole('button', { name: 'Open settings', exact: true }).click();
        await app.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(app.getByRole('button', { name: messages.en['workshoploginaction.signInWithDiscord'], exact: true })).toBeVisible();
        await app.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(app.getByRole('status', { name: 'Shared authentication state' })).toHaveText('Not connected');
        const resourceCount = fixture.evidence.filter((event) => event.path.endsWith('/artifact')).length;
        await app.getByRole('button', { name: 'Download content', exact: true }).click();
        await expect(app.getByRole('dialog').getByRole('button', { name: messages.en['workshoploginaction.signInWithDiscord'], exact: true })).toBeVisible();
        expect(fixture.evidence.filter((event) => event.path.endsWith('/artifact'))).toHaveLength(resourceCount);
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start')).toHaveLength(1);
        expect(pageErrors).toEqual([]);
        expect(fixture.errors).toEqual([]);
      } finally {
        await fixture.stop();
      }
    });
  }
}

test('Workshop React shared login keeps a top-level page open and resumes its download once', async ({ context, page }) => {
  const fixture = await startCookieAuthFixture({ consumer: 'workshop', workshopReact: true, cookieAvailable: true });
  try {
    await page.goto(`${fixture.authOrigin}/workshop/__e2e__/dpop`);
    // Work that lives only in this document, beside the operation that asks for the sign-in.
    await page.evaluate(() => { document.body.dataset.unsavedWork = 'kept'; });
    await page.getByRole('button', { name: 'Download content', exact: true }).click();
    // Accepting the terms prepares the link, so the sign-in click itself opens Discord.
    const prepared = page.waitForResponse(`${fixture.authOrigin}/api/auth/embed/external/attempt`);
    await page.getByRole('checkbox', { name: /I have read and agree to/u }).check();
    await (await prepared).finished();
    expect(context.pages()).toHaveLength(1);
    const opened = context.waitForEvent('page');
    await page.getByRole('button', { name: messages.en['workshoploginaction.signInWithDiscord'], exact: true }).click();
    await (await opened).getByRole('link', { name: 'Authorize Discord', exact: true }).click();

    await expect(page.getByRole('status', { name: 'Download result' })).toHaveText('Resource response: 204');
    await expect(page.locator('body')).toHaveAttribute('data-unsaved-work', 'kept');
    expect(fixture.evidence.filter((event) => event.path.endsWith('/artifact')))
      .toEqual([expect.objectContaining({ status: 204 })]);
    expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start'))
      .toEqual([expect.objectContaining({ method: 'GET' })]);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});
