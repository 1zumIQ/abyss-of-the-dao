import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type FrameLocator, type Page, type Request } from '@playwright/test';
import { DAOYUAN_WIKI_LEGAL_VERSION, decodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import { startCookieAuthFixture } from '../fixtures/cookie-auth-server';
import { skipUnavailableCloudWebkit } from '../fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('Cookie flow');

for (const withoutOpener of [false, true]) {
  test(`native cross-site iframe OAuth confirms a real session ${withoutOpener ? 'after returning without an opener' : 'with an opener'}`, async ({ browserName, context, page }, testInfo) => {
    const fixture = await startCookieAuthFixture(withoutOpener);
    const startRequests: Request[] = [];
    const pageErrors: string[] = [];
    let storageAccessAfterReload: boolean | null = null;
    let iframeLogout: 'success' | 'cookie-write-blocked' | null = null;
    context.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/auth/discord/start') startRequests.push(request);
    });
    context.on('page', (opened) => opened.on('pageerror', (error) => pageErrors.push(error.message)));
    page.on('pageerror', (error) => pageErrors.push(error.message));

    try {
      await page.goto(`${fixture.hostOrigin}/host`);
      await expect(page).toHaveTitle('Cross-site auth host');
      const embed = page.frameLocator('iframe[title="Wiki login"]');
      const login = embed.getByRole('button', { name: 'Sign in with Discord', exact: true });
      await expect(login).toBeDisabled();
      await embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
      const iframe = page.frames().find((frame) => frame.url().startsWith(fixture.authOrigin))!;
      const initialStorageAccess = await iframe.evaluate(async () => (
        typeof document.hasStorageAccess === 'function' ? document.hasStorageAccess() : null
      ));
      const authorizeContinuation = embed.getByRole('button', { name: 'Continue Discord sign-in', exact: true });
      const { popup, neededAuthorizationContinuation } = await openNativeLogin(context, embed);
      expect(await popup.evaluate(() => {
        const opener = window.opener as Window | null;
        return opener !== null && opener !== opener.top;
      })).toBe(!withoutOpener);
      await expect(embed.getByRole('status')).not.toContainText('Signed in: ');

      expect(startRequests).toHaveLength(1);
      expect(startRequests[0]!.method()).toBe('POST');
      expect(startRequests[0]!.isNavigationRequest()).toBe(true);
      expect(startRequests[0]!.frame()).toBe(popup.mainFrame());
      expect(startRequests[0]!.headers()['content-type']).toContain('application/x-www-form-urlencoded');
      const start = fixture.evidence.find((entry) => entry.path === '/api/auth/discord/start')!;
      expect(start).toMatchObject({ status: 303, origin: fixture.authOrigin });
      expect(fixture.providerNavigations).toEqual([{ referer: null }]);
      const form = new URLSearchParams(start.body);
      expect([...form.keys()]).toEqual(['request']);
      expect(JSON.parse(form.get('request')!)).toMatchObject({
        schemaVersion: 1,
        data: { surface: 'embed', mode: 'popup', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
          requestId: expect.stringMatching(/^[a-f0-9]{32}$/u) },
      });
      const authorize = new URL(start.location!);
      const stateCookieName = start.setCookies.find((cookie) => cookie.startsWith('__Host-daoyuan-oauth-'))!.split('=')[0]!;
      const stateCookie = (await context.cookies(fixture.authOrigin)).find((cookie) => cookie.name === stateCookieName);
      expect(stateCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
      expect(stateCookie).not.toHaveProperty('partitionKey');

      if (withoutOpener) {
        expect(await popup.evaluate(() => window.opener === null)).toBe(true);
        // Confirming too early must remain truthful and must not restart OAuth.
        await embed.getByRole('button', { name: 'Authorization complete; continue', exact: true }).click();
        await expect(embed.getByRole('status')).not.toContainText('Signed in: ');
        await expect(embed.getByRole('button', { name: 'Authorization complete; continue', exact: true })).toBeEnabled();
        expect(startRequests).toHaveLength(1);
      }
      const storageAccessBeforeCallback = await iframe.evaluate(() => document.hasStorageAccess());
      await popup.getByRole('link', { name: 'Authorize Discord' }).click();

      if (!withoutOpener) {
        // Native Storage Access differs across WebKit ports and browser profiles.
        // Assert the path implied by the granted capability, not the browser name.
        const credentialPath = storageAccessBeforeCallback
          ? '/api/auth/embed/fallback' : '/api/auth/embed/bootstrap';
        await expect.poll(() => fixture.evidence.some((entry) => entry.path === credentialPath && entry.status === 204)).toBe(true);
      }
      const confirm = embed.getByRole('button', { name: 'Authorization complete; continue', exact: true });
      if (!withoutOpener) {
        await expect.poll(async () => popup.isClosed() || await confirm.isVisible()).toBe(true);
      }
      if (!popup.isClosed()) {
        await expect(popup.getByRole('heading', { name: "Discord connected" })).toBeVisible();
        await expect(popup.getByRole('button', { name: "Return to the original page" })).toBeVisible();
        await returnFromNativePopup(popup, page);
        await expect.poll(() => popup.isClosed()).toBe(true);
        await page.bringToFront();
        if (await confirm.isVisible()) await confirm.click();
      }
      await confirmIframeSession(page);
      await expect(embed.getByRole('status')).toContainText('Signed in: Browser Fixture');

      const callback = fixture.evidence.find((entry) => entry.path === '/api/auth/discord/callback')!;
      expect(callback.status).toBe(200);
      expect(callback.cookie).toContain(`${stateCookieName}=${stateCookie!.value}`);
      expect((await context.cookies(fixture.authOrigin)).some((cookie) => cookie.name === stateCookieName)).toBe(false);
      const tokenRequest = fixture.providerRequests.find((request) => request.url.endsWith('/api/oauth2/token'))!;
      const exchange = new URLSearchParams(tokenRequest.body);
      expect(exchange.get('code')).toBe('fixture_authorization_code');
      expect(createHash('sha256').update(exchange.get('code_verifier')!).digest('base64url'))
        .toBe(authorize.searchParams.get('code_challenge'));
      expect(fixture.evidence.some((entry) => (
        entry.path === '/api/auth/session'
        && decodeAuthSessionResponse(JSON.parse(entry.responseBody))?.authenticated === true
      ))).toBe(true);
      if (!withoutOpener && !storageAccessBeforeCallback) {
        const bootstrap = fixture.evidence.find((entry) => entry.path === '/api/auth/embed/bootstrap')!;
        expect(bootstrap.status).toBe(204);
        const frame = page.frames().find((candidate) => candidate.url().startsWith(fixture.authOrigin))!;
        const replay = await frame.evaluate(async (body) => (
          await fetch('/api/auth/embed/bootstrap', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body,
          })
        ).status, bootstrap.body);
        expect(replay).toBe(401);
      }
      expect(startRequests).toHaveLength(1);
      expect(fixture.errors).toEqual([]);
      expect(pageErrors).toEqual([]);
      const screenshotPath = testInfo.outputPath('authenticated-iframe.png');
      await page.screenshot({ path: screenshotPath });
      await testInfo.attach('authenticated-iframe', {
        path: screenshotPath, contentType: 'image/png',
      });

      if (!withoutOpener) {
        await test.step('retains native Storage Access permission through logout and reload, then opens OAuth in one click', async () => {
          expect(await iframe.evaluate(() => document.hasStorageAccess())).toBe(true);
          const logoutResponse = page.waitForResponse(`${fixture.authOrigin}/api/auth/logout`);
          await embed.getByRole('button', { name: 'Sign out', exact: true }).click();
          expect((await logoutResponse).status()).toBe(204);
          await expect(embed.getByText(/^Signed out$|^Sign-out failed: /u)).toBeVisible();
          const afterLogout: unknown = await iframe.evaluate(async (): Promise<unknown> => (
            await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' })
          ).json());
          const session = decodeAuthSessionResponse(afterLogout);
          expect(session).not.toBeNull();
          if (session?.authenticated) {
            // Linux WebKit permits reading the top-level Cookie but rejects
            // third-party Set-Cookie. A 204 must not become a false UI logout.
            iframeLogout = 'cookie-write-blocked';
            await expect(embed.getByText(/^Sign-out failed: /u)).toBeVisible();
            await expect(embed.getByRole('status')).toContainText('Signed in: Browser Fixture');
            await expect(embed.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
            // Separately verify the same production logout in a writable first-
            // party context. This is not an automatic iframe recovery feature.
            const firstParty = await context.newPage();
            try {
              await firstParty.goto(`${fixture.authOrigin}/v52`);
              await firstParty.getByRole('button', { name: 'Sign out', exact: true }).click();
              await expect(firstParty.getByText('Signed out', { exact: true })).toBeVisible();
              await expect(firstParty.getByRole('status')).not.toContainText('Signed in: ');
            } finally {
              await firstParty.close();
            }
          } else {
            iframeLogout = 'success';
            await expect(embed.getByText('Signed out', { exact: true })).toBeVisible();
            await expect(embed.getByRole('status')).not.toContainText('Signed in: ');
          }
          await page.reload();
          await expect(embed.getByRole('checkbox')).not.toBeChecked();
          await expect(login).toBeDisabled();
          const reloadedIframe = page.frames().find((frame) => frame.url().startsWith(fixture.authOrigin))!;
          const sessionAfterLogout = await reloadedIframe.evaluate(async (): Promise<unknown> => (
            await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' })
          ).json());
          expect(decodeAuthSessionResponse(sessionAfterLogout)?.authenticated).toBe(false);
          storageAccessAfterReload = await reloadedIframe.evaluate(() => document.hasStorageAccess());
          await embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
          const reopened = context.waitForEvent('page', { timeout: 8_000 });
          await login.click();
          // Do not click a denial continuation: the browser already granted this
          // origin's Storage Access permission in the completed first attempt.
          const nextPopup = await reopened;
          await expect(nextPopup).toHaveTitle('Discord provider fixture');
          await expect(authorizeContinuation).not.toBeVisible();
          expect(startRequests).toHaveLength(2);
          expect(startRequests[1]!.isNavigationRequest()).toBe(true);
          expect(startRequests[1]!.frame()).toBe(nextPopup.mainFrame());
          expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start'))
            .toEqual([expect.objectContaining({ status: 303 }), expect.objectContaining({ status: 303 })]);
        });
      }

      expect(fixture.errors).toEqual([]);
      expect(pageErrors).toEqual([]);
      const evidencePath = testInfo.outputPath('native-cookie-flow-evidence.json');
      await writeFile(evidencePath, JSON.stringify({
        browser: browserName, authOrigin: fixture.authOrigin, hostOrigin: fixture.hostOrigin,
        initialStorageAccess, storageAccessBeforeCallback, neededAuthorizationContinuation, withoutOpener, storageAccessAfterReload, iframeLogout,
        providerNavigations: fixture.providerNavigations,
        requests: fixture.evidence.map(({ method, path, origin, destination, status, cookie }) => ({
          method, path, origin, destination, status, hasCookie: cookie.length > 0,
        })),
      }, null, 2));
      await testInfo.attach('native-cookie-flow-evidence', { path: evidencePath, contentType: 'application/json' });
    } finally {
      await fixture.stop();
    }
  });
}

// Keep grant redemption coverage deterministic even on ports that grant native
// Storage Access immediately. Only this capability is injected; OAuth, PKCE,
// postMessage delivery, grant storage and HTTP handlers remain the real fixture.
test('a denied Storage Access capability redeems the OAuth grant only once', async ({ browserName, context, page }) => {
  await context.addInitScript(() => {
    document.hasStorageAccess = async () => false;
    document.requestStorageAccess = async () => { throw new DOMException('Denied by test policy', 'NotAllowedError'); };
  });
  const fixture = await startCookieAuthFixture();
  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    const embed = page.frameLocator('iframe[title="Wiki login"]');
    await embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
    const { popup } = await openNativeLogin(context, embed);
    await expect(embed.getByRole('status')).not.toContainText('Signed in: ');
    await popup.getByRole('link', { name: 'Authorize Discord' }).click();
    await expect.poll(() => fixture.evidence.some((entry) => entry.path === '/api/auth/embed/bootstrap' && entry.status === 204)).toBe(true);
    const bootstrap = fixture.evidence.find((entry) => entry.path === '/api/auth/embed/bootstrap')!;
    const iframe = page.frames().find((frame) => frame.url().startsWith(fixture.authOrigin))!;
    const replayStatus = await iframe.evaluate(async (body) => (
      await fetch('/api/auth/embed/bootstrap', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body,
      })
    ).status, bootstrap.body);
    expect(replayStatus).toBe(401);
    // CHIPS persistence is a Chromium capability. Use the real session issued by
    // the production bootstrap handler, then authenticate again after reloading
    // the third-party host without another OAuth or bootstrap request.
    if (browserName === 'chromium') {
      await test.step('retains the real partitioned session across the host reload', async () => {
        await expect(embed.getByRole('status')).toContainText('Signed in: Browser Fixture');
        const cookie = (await context.cookies(fixture.authOrigin))
          .find(({ name }) => name === '__Host-daoyuan-embed-session');
        expect(cookie).toMatchObject({
          httpOnly: true,
          secure: true,
          sameSite: 'None',
          partitionKey: 'https://localhost',
        });
        const beforeReload = fixture.evidence.length;
        await page.reload();
        await expect(embed.getByRole('status')).toContainText('Signed in: Browser Fixture');
        const reloadedRequests = fixture.evidence.slice(beforeReload);
        const sessionReads = reloadedRequests.filter((entry) => entry.path === '/api/auth/session');
        expect(sessionReads).toEqual(expect.arrayContaining([expect.objectContaining({
          status: 200,
          cookie: expect.stringContaining(`${cookie!.name}=${cookie!.value}`),
        })]));
        expect(sessionReads.some((entry) => (
          decodeAuthSessionResponse(JSON.parse(entry.responseBody))?.authenticated === true
        ))).toBe(true);
        expect(reloadedRequests.filter((entry) => (
          entry.path === '/api/auth/embed/bootstrap' || entry.path === '/api/auth/embed/fallback'
        ))).toEqual([]);
      });
    }
    expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start')).toHaveLength(1);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

for (const navigation of ['popup', 'redirect'] as const) {
  test.describe(`top-level ${navigation}`, () => {
    if (navigation === 'redirect') {
      test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
    }

    test('native OAuth preserves the request origin and completes the session', async ({ context, page }) => {
      const fixture = await startCookieAuthFixture();
      try {
        await page.goto(`${fixture.authOrigin}/v52`);
        await page.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
        const opened = navigation === 'popup' ? context.waitForEvent('page') : null;
        await page.getByRole('button', { name: 'Sign in with Discord', exact: true }).click();
        const authorizationPage = opened ? await opened : page;
        await expect(authorizationPage).toHaveTitle('Discord provider fixture');

        const starts = fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start');
        expect(starts).toHaveLength(1);
        expect(starts[0]).toMatchObject({ method: 'POST', status: 303, origin: fixture.authOrigin });
        expect(starts[0]!.setCookies.some((cookie) => cookie.startsWith('__Host-daoyuan-oauth-'))).toBe(true);
        const request: unknown = JSON.parse(new URLSearchParams(starts[0]!.body).get('request')!);
        expect(request).toMatchObject({ data: { mode: navigation, returnTo: '/v52' } });
        expect(fixture.providerNavigations).toEqual([{ referer: null }]);

        await authorizationPage.getByRole('link', { name: 'Authorize Discord' }).click();
        await expect(page.getByRole('status')).toContainText('Signed in: Browser Fixture');
        expect(fixture.evidence.some((entry) => entry.path === '/api/auth/discord/callback' && entry.status === 200)).toBe(true);
        expect(fixture.evidence.some((entry) => (
          entry.path === '/api/auth/session'
          && decodeAuthSessionResponse(JSON.parse(entry.responseBody))?.authenticated === true
        ))).toBe(true);
        expect(fixture.errors).toEqual([]);
      } finally {
        await fixture.stop();
      }
    });
  });
}

test('an invalid OAuth state stays readable and permits cancellation followed by fresh consent', async ({ context, page }, testInfo) => {
  const fixture = await startCookieAuthFixture();
  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    const embed = page.frameLocator('iframe[title="Wiki login"]');
    const consent = embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' });
    await consent.check();
    const { popup } = await openNativeLogin(context, embed);
    await expect(consent).not.toBeChecked();

    // Exercise the actual unverifiable-state producer. It cannot supply the
    // request ID or surface, so the iframe must not accept its result as bound.
    const invalidCallback = await popup.goto(`${fixture.authOrigin}/api/auth/discord/callback?code=fixture_authorization_code`);
    expect(invalidCallback?.status()).toBe(400);
    await expect(popup.getByRole('heading', { name: /failed/i })).toBeVisible();
    await expect(popup.getByText(/expired/i)).toBeVisible();
    const returnButton = popup.getByRole('button', { name: "Return to the original page" });
    await expect(returnButton).toBeVisible();
    expect(popup.isClosed()).toBe(false);
    await expect(embed.getByRole('status')).not.toContainText('Signed in: ');
    expect(fixture.providerRequests).toEqual([]);

    const failureScreenshot = testInfo.outputPath('invalid-state-recovery.png');
    await popup.screenshot({ path: failureScreenshot });
    await testInfo.attach('invalid-state-recovery', { path: failureScreenshot, contentType: 'image/png' });
    await returnFromNativePopup(popup, page);
    await expect.poll(() => popup.isClosed()).toBe(true);
    await page.bringToFront();
    const cancel = embed.getByRole('button', { name: "Cancel sign-in", exact: true });
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(cancel).not.toBeVisible();
    await expect(embed.getByRole('button', { name: 'Authorization complete; continue', exact: true })).not.toBeVisible();
    await expect(consent).not.toBeChecked();
    await expect(embed.getByRole('button', { name: 'Sign in with Discord', exact: true })).toBeDisabled();
    expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start')).toHaveLength(1);

    await consent.check();
    const { popup: retryPopup } = await openNativeLogin(context, embed);
    await expect(consent).not.toBeChecked();
    const starts = fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start');
    expect(starts).toHaveLength(2);
    expect(starts.map(({ method, status }) => ({ method, status })))
      .toEqual([{ method: 'POST', status: 303 }, { method: 'POST', status: 303 }]);
    expect(starts[1]!.body).not.toBe(starts[0]!.body);
    expect(fixture.providerRequests).toEqual([]);
    expect(fixture.errors).toEqual([]);
    await retryPopup.close();
  } finally {
    await fixture.stop();
  }
});

async function returnFromNativePopup(popup: Page, host: Page): Promise<void> {
  // A real return action (or confirmed session completion) can close the popup
  // before the browser acknowledges native input. Other failures still fail.
  const closed = popup.waitForEvent('close', { timeout: 8_000 });
  const [closure, click] = await Promise.allSettled([
    closed,
    popup.getByRole('button', { name: "Return to the original page" }).click({ noWaitAfter: true }),
  ]);
  if (closure.status === 'rejected') throw closure.reason;
  if (click.status === 'rejected' && (!(click.reason instanceof Error)
    || click.reason.message.split('\n')[0] !== 'locator.click: Target page, context or browser has been closed')) {
    throw click.reason;
  }
  expect(popup.context().browser()?.isConnected()).toBe(true);
  expect(host.isClosed()).toBe(false);
}

async function openNativeLogin(context: BrowserContext, embed: FrameLocator) {
  const pageCount = context.pages().length;
  const opened = context.waitForEvent('page');
  await embed.getByRole('button', { name: 'Sign in with Discord', exact: true }).click();
  const authorizeContinuation = embed.getByRole('button', { name: 'Continue Discord sign-in', exact: true });
  await expect.poll(async () => (
    context.pages().length > pageCount || await authorizeContinuation.isVisible()
  )).toBe(true);
  const neededAuthorizationContinuation = await authorizeContinuation.isVisible();
  if (neededAuthorizationContinuation) await authorizeContinuation.click();
  const popup = await opened;
  await expect(popup).toHaveTitle('Discord provider fixture');
  return { popup, neededAuthorizationContinuation };
}

async function confirmIframeSession(page: Page) {
  const frame = page.frames().find((candidate) => candidate.url().includes('/embed/applause'))!;
  await expect.poll(async () => {
    const body = await frame.evaluate(async (): Promise<unknown> => {
      const response = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
      return response.json();
    });
    return decodeAuthSessionResponse(body)?.authenticated;
  }).toBe(true);
}
