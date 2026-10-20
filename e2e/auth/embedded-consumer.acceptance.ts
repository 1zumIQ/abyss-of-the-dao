import { createHash } from 'node:crypto';
import { expect, test, type Request } from '@playwright/test';
import {
  decodeAuthSessionResponse,
  decodeDpopAttemptCreateResponse,
  decodeDpopAttemptResultResponse,
  decodeEmbedCookieProbeResponse,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { startCookieAuthFixture } from '../fixtures/cookie-auth-server';
import { skipUnavailableCloudWebkit } from '../fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('DPoP');

for (const scenario of ['wiki', 'workshop'] as const) {
  test(`${scenario} cross-site settings login completes bound DPoP OAuth, restores and logs out`, async ({
    browserName, context, page,
  }, testInfo) => {
    const fixture = await startCookieAuthFixture(true, { consumer: scenario });
    const pageErrors: string[] = [];
    const consoleMessages: string[] = [];
    const nativeStarts: Request[] = [];
    context.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/auth/discord/start') nativeStarts.push(request);
    });
    context.on('page', (opened) => opened.on('pageerror', (error) => pageErrors.push(error.message)));
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(message.text());
    });
    await context.addInitScript((withoutStorageAccess: boolean) => {
      Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });
      // Chromium permits loopback third-party Cookies and reports Storage Access
      // granted. Explicitly emulate an absent API there; WebKit exercises native
      // denial. Cookie probe handlers, WebCrypto and IndexedDB remain real.
      if (withoutStorageAccess) {
        Object.defineProperty(Document.prototype, 'hasStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(Document.prototype, 'requestStorageAccess', { configurable: true, value: undefined });
      }
    }, browserName === 'chromium');

    try {
      await page.goto(`${fixture.hostOrigin}/host`);
      await expect(page).toHaveTitle('Cross-site auth host');
      const embed = page.frameLocator('iframe[title="Wiki login"]');
      await expect(embed.getByRole('heading', { name: 'Wiki sign-in' })).toBeVisible();
      const frame = page.frames().find((candidate) => candidate.url().startsWith(fixture.authOrigin))!;
      expect(new URL(frame.url()).hostname).not.toBe(new URL(page.url()).hostname);
      expect(await frame.evaluate(() => window.self !== window.top)).toBe(true);
      const initialStorageAccess = await frame.evaluate(async () => (
        typeof document.hasStorageAccess === 'function' ? document.hasStorageAccess() : null
      ));
      expect(initialStorageAccess).not.toBe(true);
      const originalUrl = frame.url();
      await embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
      await embed.getByRole('button', { name: 'Sign in with Discord', exact: true }).click();
      await expect(embed.getByRole('button', { name: 'Continue Discord sign-in', exact: true })).toBeVisible();
      await expect.poll(() => fixture.evidence.some((entry) => entry.path === '/api/auth/dpop/attempt')).toBe(true);
      expect(context.pages()).toHaveLength(1);
      expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start')).toHaveLength(0);
      const probe = fixture.evidence.filter((entry) => entry.path === '/api/auth/embed/cookie-probe');
      expect(probe.map((entry) => decodeEmbedCookieProbeResponse(JSON.parse(entry.responseBody))))
        .toEqual([
          { operation: 'issued', challenge: expect.any(String) },
          { operation: 'confirmed', cookieRoundTrip: 'unavailable' },
        ]);
      const created = fixture.evidence.find((entry) => entry.path === '/api/auth/dpop/attempt')!;
      const attempt = decodeDpopAttemptCreateResponse(JSON.parse(created.responseBody));
      expect(created.status).toBe(201);
      expect(attempt).not.toBeNull();
      const policyId = scenario === 'wiki'
        ? WIKI_APPLAUSE_CONSUMER_POLICY_ID
        : WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID;
      expect(attempt!.attempt.data.consumerPolicyId).toBe(policyId);

      const opened = context.waitForEvent('page');
      await embed.getByRole('button', { name: 'Continue Discord sign-in', exact: true }).click();
      const popup = await opened;
      await expect(popup).toHaveTitle('Discord provider fixture');
      expect(await popup.evaluate(() => window.opener === null)).toBe(true);
      expect(frame.url()).toBe(originalUrl);
      expect(page.url()).toBe(`${fixture.hostOrigin}/host`);
      const starts = fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start');
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({ method: 'GET', status: 302 });
      expect(nativeStarts).toHaveLength(1);
      expect(nativeStarts[0]!.url()).toBe(attempt!.startUrl);
      expect(nativeStarts[0]!.isNavigationRequest()).toBe(true);
      expect(nativeStarts[0]!.frame()).toBe(popup.mainFrame());
      const authorize = new URL(starts[0]!.location!);
      expect(fixture.providerNavigations).toEqual([{ referer: null }]);
      await expect(embed.getByRole('status')).not.toContainText('Connected: ');
      await expect.poll(() => fixture.evidence.some((entry) => (
        entry.path === '/api/auth/dpop/attempt/result'
        && decodeDpopAttemptResultResponse(JSON.parse(entry.responseBody))?.status === 'pending'
      ))).toBe(true);

      await popup.getByRole('link', { name: 'Authorize Discord' }).click();
      await expect(popup.getByRole('heading', { name: "Discord connected" })).toBeVisible();
      await expect(embed.getByRole('status')).toContainText('Connected: Discord');
      await expect(embed.getByRole('button', { name: 'Sign in with Discord', exact: true })).toBeHidden();
      const connected = await frame.evaluate(() => window.readEmbeddedDpopEvidence!());
      expect(connected).toMatchObject({
        embedded: true, broadcastChannelUnavailable: true, fullSessionAuthenticated: false,
        credentialPresent: true, keyExtractable: false,
        loginResult: { kind: 'authorized', intent: 'settings', context: { kind: 'dpop-consumer', consumerPolicyId: policyId } },
      });
      const providerExchange = fixture.providerRequests.find((request) => request.url.endsWith('/api/oauth2/token'))!;
      expect(createHash('sha256').update(new URLSearchParams(providerExchange.body).get('code_verifier')!).digest('base64url'))
        .toBe(authorize.searchParams.get('code_challenge'));
      expect(fixture.evidence.some((entry) => entry.path === '/api/auth/discord/callback' && entry.status === 200)).toBe(true);

      await embed.getByRole('button', { name: 'Request protected resource' }).click();
      await expect(embed.getByText('Resource response: 204', { exact: true })).toBeVisible();
      const resourcePath = scenario === 'wiki'
        ? '/api/v1/characters/applause/quota'
        : '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact';
      const resource = fixture.evidence.find((entry) => entry.path === resourcePath)!;
      expect(resource).toMatchObject({ status: 204, authorization: expect.stringMatching(/^DPoP /u), dpop: expect.any(String) });
      // The fixture resource uses the shared verifier. A replay of the exact
      // browser proof fails, proving 204 was gated by verification and replay CAS.
      const replay = await context.request.get(`${fixture.authOrigin}${resourcePath}${scenario === 'wiki' ? '?characterId=2' : ''}`, {
        headers: { Authorization: resource.authorization!, DPoP: resource.dpop! },
      });
      expect(replay.status()).toBe(401);
      expect(connected.persistedValues.join('\n')).not.toContain(attempt!.pollSecret);
      expect(connected.persistedValues.join('\n')).not.toContain(resource.authorization!.slice('DPoP '.length));
      const screenshot = testInfo.outputPath('connected-embedded-consumer.png');
      await page.screenshot({ path: screenshot });
      await testInfo.attach('connected-embedded-consumer', { path: screenshot, contentType: 'image/png' });

      await popup.close();
      await page.reload();
      await expect(embed.getByRole('status')).toContainText('Connected: Discord');
      const restoredFrame = page.frames().find((candidate) => candidate.url().startsWith(fixture.authOrigin))!;
      expect(await restoredFrame.evaluate(() => window.readEmbeddedDpopEvidence!())).toMatchObject({
        generation: connected.generation, credentialPresent: true, keyExtractable: false,
        fullSessionAuthenticated: false,
      });
      await embed.getByRole('button', { name: 'Request protected resource' }).click();
      await expect(embed.getByText('Resource response: 204', { exact: true })).toBeVisible();
      expect(fixture.evidence.filter((entry) => entry.path === resourcePath && entry.status === 204)).toHaveLength(2);
      expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/dpop/token' && entry.status === 200)).toHaveLength(2);
      expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/discord/start')).toHaveLength(1);

      await embed.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(embed.getByRole('button', { name: 'Sign out', exact: true })).toBeHidden();
      await expect(embed.getByRole('button', { name: 'Sign in with Discord', exact: true })).toBeVisible();
      expect(await restoredFrame.evaluate(() => window.readEmbeddedDpopEvidence!())).toMatchObject({
        credentialPresent: false, authorizationCount: 0, fullSessionAuthenticated: false,
      });
      await embed.getByRole('button', { name: 'Request protected resource' }).click();
      await expect(embed.getByText('Resource response: 401', { exact: true })).toBeVisible();
      await page.reload();
      await expect(embed.getByRole('status')).toHaveText('Not signed in');
      expect(fixture.evidence.filter((entry) => entry.path === '/api/auth/session').every((entry) => (
        decodeAuthSessionResponse(JSON.parse(entry.responseBody))?.authenticated === false
      ))).toBe(true);
      expect(fixture.errors).toEqual([]);
      expect(pageErrors).toEqual([]);
      await testInfo.attach('embedded-consumer-evidence', {
        contentType: 'application/json',
        body: JSON.stringify({
          project: testInfo.project.name, viewport: page.viewportSize(), initialStorageAccess,
          hostOrigin: fixture.hostOrigin, authOrigin: fixture.authOrigin,
          fixtureCookieWritesDropped: true, physicalIpad: false,
          storageAccessApiControlledAbsent: browserName === 'chromium',
          consoleMessages,
          requests: fixture.evidence.map(({ method, path, status }) => ({ method, path, status })),
        }, null, 2),
      });
    } finally {
      await fixture.stop();
    }
  });
}
