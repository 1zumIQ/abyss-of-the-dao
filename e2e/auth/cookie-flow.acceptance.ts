import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, test, type FrameLocator, type Page, type Request } from '@playwright/test';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeAuthResultMessage,
  decodeAuthSessionResponse,
  embedCookieProbeResponseCodec,
  encodeDiscordAuthStartRequest,
  externalAuthAttemptCreateResponseCodec,
} from '@daoyuan/auth/contracts';
import { startCookieAuthFixture, type AuthHttpEvidence } from '../fixtures/cookie-auth-server';

type Fixture = Awaited<ReturnType<typeof startCookieAuthFixture>>;

const consentName = 'I have read and agree to the current terms';
const loginName = 'Sign in with Discord';
const authorizeName = 'Continue Discord sign-in';
const confirmName = 'Authorization complete; continue';

const requestsTo = (fixture: Fixture, path: string): AuthHttpEvidence[] => (
  fixture.evidence.filter((entry) => entry.path === path)
);
const embedFrame = (fixture: Fixture, page: Page) => (
  page.frames().find((frame) => frame.url().startsWith(fixture.authOrigin))!
);

test('a cross-site embed signs in through one bound link and keeps its session', async ({ browserName, context, page }, testInfo) => {
  const fixture = await startCookieAuthFixture();
  const starts: Request[] = [];
  const pageErrors: string[] = [];
  context.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/discord/start') starts.push(request);
  });
  context.on('page', (opened) => opened.on('pageerror', (error) => pageErrors.push(error.message)));
  page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    const embed = page.frameLocator('iframe[title="Wiki login"]');
    const login = embed.getByRole('button', { name: loginName, exact: true });
    await expect(login).toBeDisabled();
    const iframe = embedFrame(fixture, page);
    const tab = await openBoundLogin(fixture, page, embed);

    // The link carries the whole request. The frame sends no form, and the page
    // it opens can reach neither the frame nor the attempt's poll secret.
    expect(starts).toHaveLength(1);
    expect(starts[0]!.method()).toBe('GET');
    expect(starts[0]!.frame()).toBe(tab.mainFrame());
    expect(await tab.evaluate(() => window.opener === null)).toBe(true);
    const created = externalAuthAttemptCreateResponseCodec
      .decode(JSON.parse(requestsTo(fixture, '/api/auth/embed/external/attempt')[0]!.responseBody)).data!;
    expect(starts[0]!.url()).toBe(created.startUrl);
    expect(starts[0]!.url()).not.toContain(created.pollSecret);
    expect(fixture.providerNavigations).toEqual([{ referer: null }]);
    const start = requestsTo(fixture, '/api/auth/discord/start')[0]!;
    const authorize = new URL(start.location!);
    const stateCookieName = start.setCookies.find((cookie) => cookie.startsWith('__Host-daoyuan-oauth-'))!.split('=')[0]!;
    const stateCookie = (await context.cookies(fixture.authOrigin)).find((cookie) => cookie.name === stateCookieName);
    expect(stateCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
    expect(stateCookie).not.toHaveProperty('partitionKey');
    await expect(embed.getByRole('status')).not.toContainText('Signed in: ');

    const storageAccessBeforeCallback = await iframe.evaluate(() => document.hasStorageAccess());
    await tab.getByRole('link', { name: 'Authorize Discord' }).click();
    await expect(tab.getByRole('heading', { name: 'Discord connected' })).toBeVisible();
    const signedIn = embed.getByRole('status').getByText('Signed in: Browser Fixture');
    const confirm = embed.getByRole('button', { name: confirmName, exact: true });
    await expect(signedIn.or(confirm)).toBeVisible();
    const neededConfirmation = await confirm.isVisible();
    await returnToEmbed(tab, page);
    if (neededConfirmation) await confirm.click();
    await expect(signedIn).toBeVisible();

    const callback = requestsTo(fixture, '/api/auth/discord/callback')[0]!;
    expect(callback.status).toBe(200);
    expect(callback.cookie).toContain(`${stateCookieName}=${stateCookie!.value}`);
    expect((await context.cookies(fixture.authOrigin)).some((cookie) => cookie.name === stateCookieName)).toBe(false);
    const tokenRequest = fixture.providerRequests.find((request) => request.url.endsWith('/api/oauth2/token'))!;
    const exchange = new URLSearchParams(tokenRequest.body);
    expect(exchange.get('code')).toBe('fixture_authorization_code');
    expect(createHash('sha256').update(exchange.get('code_verifier')!).digest('base64url'))
      .toBe(authorize.searchParams.get('code_challenge'));
    expect(await readsAuthenticatedSession(iframe)).toBe(true);
    // The delivered result is gone: whoever learns the poll secret later gets nothing.
    const result = requestsTo(fixture, '/api/auth/embed/external/attempt/result').at(-1)!;
    expect(result.status).toBe(200);
    expect(await postFrom(iframe, '/api/auth/embed/external/attempt/result', result.body)).toBe(401);
    expect(requestsTo(fixture, '/api/auth/embed/bootstrap')).toEqual([]);
    expect(starts).toHaveLength(1);
    const screenshotPath = testInfo.outputPath('authenticated-iframe.png');
    await page.screenshot({ path: screenshotPath });
    await testInfo.attach('authenticated-iframe', { path: screenshotPath, contentType: 'image/png' });

    let iframeLogout: 'success' | 'cookie-write-blocked' | null = null;
    let storageAccessAfterReload: boolean | null = null;
    await test.step('signs out, reloads and signs in again without a second permission prompt', async () => {
      const logoutResponse = page.waitForResponse(`${fixture.authOrigin}/api/auth/logout`);
      await embed.getByRole('button', { name: 'Sign out', exact: true }).click();
      expect((await logoutResponse).status()).toBe(204);
      await expect(embed.getByText(/^Signed out$|^Sign-out failed: /u)).toBeVisible();
      const stillSignedIn = await readsAuthenticatedSession(iframe);
      expect(stillSignedIn).toBeDefined();
      if (stillSignedIn) {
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
      const reloadedIframe = embedFrame(fixture, page);
      expect(await readsAuthenticatedSession(reloadedIframe)).toBe(false);
      storageAccessAfterReload = await reloadedIframe.evaluate(() => document.hasStorageAccess());
      await openBoundLogin(fixture, page, embed);
      expect(starts.map((request) => request.method())).toEqual(['GET', 'GET']);
      expect(starts[1]!.url()).not.toBe(starts[0]!.url());
    });

    expect(fixture.errors).toEqual([]);
    expect(pageErrors).toEqual([]);
    const evidencePath = testInfo.outputPath('native-cookie-flow-evidence.json');
    await writeFile(evidencePath, JSON.stringify({
      browser: browserName, authOrigin: fixture.authOrigin, hostOrigin: fixture.hostOrigin,
      storageAccessBeforeCallback, neededConfirmation, storageAccessAfterReload, iframeLogout,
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

// Only the Storage Access capability is injected, so that both engines refuse it.
// OAuth, PKCE, the Cookie probe and the HTTP handlers remain the real fixture.
test('after Storage Access denial only a session the frame can read completes sign-in', async ({ browserName, context, page }) => {
  await context.addInitScript(() => {
    document.hasStorageAccess = async () => false;
    document.requestStorageAccess = async () => { throw new DOMException('Denied by test policy', 'NotAllowedError'); };
  });
  const fixture = await startCookieAuthFixture();
  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    const embed = page.frameLocator('iframe[title="Wiki login"]');
    const tab = await openBoundLogin(fixture, page, embed);
    await tab.getByRole('link', { name: 'Authorize Discord' }).click();
    await expect(tab.getByRole('heading', { name: 'Discord connected' })).toBeVisible();

    const signedIn = embed.getByRole('status').getByText('Signed in: Browser Fixture');
    const confirm = embed.getByRole('button', { name: confirmName, exact: true });
    await expect(signedIn.or(confirm)).toBeVisible();
    const iframe = embedFrame(fixture, page);
    const authenticated = await readsAuthenticatedSession(iframe);
    const result = requestsTo(fixture, '/api/auth/embed/external/attempt/result').at(-1)!;
    expect(result.setCookies.some((cookie) => cookie.startsWith('__Host-daoyuan-embed-session='))).toBe(true);
    // Some engines can read the primary Cookie after the callback even if the probe missed.
    if (authenticated) {
      await expect(signedIn).toBeVisible();
    } else {
      const probe = requestsTo(fixture, '/api/auth/embed/cookie-probe').at(-1)!;
      expect(embedCookieProbeResponseCodec.decode(JSON.parse(probe.responseBody)).data)
        .toEqual({ operation: 'confirmed', cookieRoundTrip: 'unavailable' });
      expect(authenticated).toBe(false);
      expect(Boolean(requestsTo(fixture, '/api/auth/session').at(-1)!.cookie)).toBe(false);
      await expect(confirm).toBeVisible();
      await expect(embed.getByRole('button', { name: 'Sign out', exact: true })).toBeHidden();
      await embed.getByRole('button', { name: 'Cancel sign-in', exact: true }).click();
      await expect(confirm).toBeHidden();
      await expect(embed.getByRole('checkbox')).not.toBeChecked();
    }

    // Chromium must retain the partitioned session across reload even with access denied.
    if (browserName === 'chromium') {
      const cookie = (await context.cookies(fixture.authOrigin))
        .find(({ name }) => name === '__Host-daoyuan-embed-session');
      expect(cookie).toMatchObject({
        httpOnly: true, secure: true, sameSite: 'None', partitionKey: 'https://localhost',
      });
      const beforeReload = fixture.evidence.length;
      await page.reload();
      await expect(embed.getByRole('status')).toContainText('Signed in: Browser Fixture');
      const reads = fixture.evidence.slice(beforeReload);
      expect(reads.some((entry) => (
        entry.path === '/api/auth/session' && entry.cookie.includes(`${cookie!.name}=${cookie!.value}`)
      ))).toBe(true);
      expect(reads.filter((entry) => entry.path !== '/api/auth/session')).toEqual([]);
    }
    expect(requestsTo(fixture, '/api/auth/dpop/attempt')).toHaveLength(0);
    expect(requestsTo(fixture, '/api/auth/discord/start')).toHaveLength(1);
    expect(requestsTo(fixture, '/api/auth/embed/external/attempt')).toHaveLength(1);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

test('a top-level page signs in on its own tab and returns to the exact location', async ({ context, page }) => {
  const fixture = await startCookieAuthFixture();
  try {
    const location = `${fixture.authOrigin}/v52?tab=profile#account`;
    await page.goto(location);
    await page.getByRole('checkbox', { name: consentName }).check();
    await page.getByRole('button', { name: loginName, exact: true }).click();
    await expect(page).toHaveTitle('Discord provider fixture');

    const starts = requestsTo(fixture, '/api/auth/discord/start');
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ method: 'POST', status: 303, origin: fixture.authOrigin });
    expect(starts[0]!.setCookies.some((cookie) => cookie.startsWith('__Host-daoyuan-oauth-'))).toBe(true);
    const request: unknown = JSON.parse(new URLSearchParams(starts[0]!.body).get('request')!);
    expect(request).toMatchObject({ data: { mode: 'redirect', returnTo: '/v52?tab=profile#account' } });
    expect(fixture.providerNavigations).toEqual([{ referer: null }]);

    await page.getByRole('link', { name: 'Authorize Discord' }).click();
    await expect(page.getByRole('status')).toContainText('Signed in: Browser Fixture');
    expect(page.url()).toBe(location);
    expect(context.pages()).toHaveLength(1);
    expect(decodeAuthSessionResponse(JSON.parse(requestsTo(fixture, '/api/auth/session').at(-1)!.responseBody))?.authenticated).toBe(true);
    // Only the consented form starts a redirect.
    expect((await context.request.get(`${fixture.authOrigin}/api/auth/discord/start`)).status()).toBe(400);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

test('an invalid OAuth state stays readable and permits cancellation followed by fresh consent', async ({ page }, testInfo) => {
  const fixture = await startCookieAuthFixture();
  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    const embed = page.frameLocator('iframe[title="Wiki login"]');
    const consent = embed.getByRole('checkbox', { name: consentName });
    const tab = await openBoundLogin(fixture, page, embed);

    // Exercise the actual unverifiable-state producer. It cannot name the
    // attempt that it failed, so the embed keeps waiting until it is cancelled.
    const invalidCallback = await tab.goto(`${fixture.authOrigin}/api/auth/discord/callback?code=fixture_authorization_code`);
    expect(invalidCallback?.status()).toBe(400);
    await expect(tab.getByRole('heading', { name: /failed/i })).toBeVisible();
    await expect(tab.getByText(/expired/i)).toBeVisible();
    const failureScreenshot = testInfo.outputPath('invalid-state-recovery.png');
    await tab.screenshot({ path: failureScreenshot });
    await testInfo.attach('invalid-state-recovery', { path: failureScreenshot, contentType: 'image/png' });
    await returnToEmbed(tab, page);

    const cancel = embed.getByRole('button', { name: 'Cancel sign-in', exact: true });
    await cancel.click();
    await expect(cancel).not.toBeVisible();
    await expect(consent).not.toBeChecked();
    await expect(embed.getByRole('button', { name: loginName, exact: true })).toBeDisabled();

    await openBoundLogin(fixture, page, embed);
    const attempts = requestsTo(fixture, '/api/auth/embed/external/attempt').map((entry) => (
      externalAuthAttemptCreateResponseCodec.decode(JSON.parse(entry.responseBody)).data!.attemptId
    ));
    expect(new Set(attempts).size).toBe(2);
    expect(fixture.providerRequests).toEqual([]);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

// The bytes a page of an older release still sends, played without that release.
// Remove this with the popup delivery it covers (packages/auth/README.md).
test('an older release\'s popup still delivers its grant, which redeems once', async ({ context, page }) => {
  const fixture = await startCookieAuthFixture();
  try {
    await page.goto(`${fixture.hostOrigin}/host`);
    await expect(page.frameLocator('iframe[title="Wiki login"]').getByRole('status')).toHaveText('Not signed in');
    const iframe = embedFrame(fixture, page);
    const requestId = 'r'.repeat(32);
    const opened = context.waitForEvent('page');
    const delivered = iframe.evaluate((request) => new Promise<unknown>((resolve) => {
      window.addEventListener('message', (event) => { if (event.origin === location.origin) resolve(event.data); });
      const form = document.createElement('form');
      Object.assign(form, { method: 'post', action: '/api/auth/discord/start', target: '_blank' });
      form.setAttribute('rel', 'opener');
      const input = Object.assign(document.createElement('input'), { type: 'hidden', name: 'request', value: request });
      form.append(input);
      document.body.append(form);
      form.submit();
    }), JSON.stringify(encodeDiscordAuthStartRequest({
      surface: 'embed', mode: 'popup', returnTo: '/embed/applause', requestId,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })));
    const popup = await opened;
    await popup.getByRole('link', { name: 'Authorize Discord' }).click();

    const result = decodeAuthResultMessage(await delivered);
    expect(result).toMatchObject({ ok: true, surface: 'embed', requestId, grant: expect.any(String) });
    const body = JSON.stringify({ schemaVersion: 2, data: { grant: result!.ok ? result!.grant : '' } });
    expect(await postFrom(iframe, '/api/auth/embed/bootstrap', body)).toBe(204);
    expect(await postFrom(iframe, '/api/auth/embed/bootstrap', body)).toBe(401);
    expect(fixture.errors).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

/**
 * Consents and opens Discord. An embed that already has Storage Access
 * prepares its link on consent and opens it in the sign-in click. Any other
 * asks for access in that click, so its link takes a click of its own.
 */
async function openBoundLogin(fixture: Fixture, host: Page, embed: FrameLocator): Promise<Page> {
  const consent = embed.getByRole('checkbox', { name: consentName });
  const signIn = embed.getByRole('button', { name: loginName, exact: true });
  const authorize = embed.getByRole('button', { name: authorizeName, exact: true });
  const hasAccess = await embedFrame(fixture, host).evaluate(() => document.hasStorageAccess());
  const prepared = host.waitForResponse(`${fixture.authOrigin}/api/auth/embed/external/attempt`);
  await consent.check();
  if (!hasAccess) {
    await signIn.click();
    await expect(authorize).toBeVisible();
    await expect(consent).not.toBeChecked();
  }
  await (await prepared).finished();
  const opened = host.context().waitForEvent('page');
  await (hasAccess ? signIn : authorize).click();
  const tab = await opened;
  await expect(tab).toHaveTitle('Discord provider fixture');
  return tab;
}

/** Uses the callback page's own way back. A tab that its browser refuses to close leaves for the site. */
async function returnToEmbed(tab: Page, host: Page): Promise<void> {
  const callbackUrl = tab.url();
  // The page can close before the browser acknowledges the click that closed it.
  await tab.getByRole('button', { name: 'Return' }).click({ noWaitAfter: true }).catch((error: unknown) => {
    if (!tab.isClosed()) throw error;
  });
  await expect.poll(() => tab.isClosed() || tab.url() !== callbackUrl).toBe(true);
  await host.bringToFront();
}

function postFrom(frame: ReturnType<typeof embedFrame>, path: string, body: string): Promise<number> {
  return frame.evaluate(async ([url, content]) => (await fetch(url!, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: content!,
  })).status, [path, body]);
}

async function readsAuthenticatedSession(frame: ReturnType<typeof embedFrame>): Promise<boolean | undefined> {
  const body: unknown = await frame.evaluate(async (): Promise<unknown> => (
    await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' })
  ).json());
  return decodeAuthSessionResponse(body)?.authenticated;
}
