import { expect, test } from '@playwright/test';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { applauseWeeklyResponseCodec } from '@daoyuan/applause/protocol';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import {
  boundDpopAttemptCodec,
  DAOYUAN_WIKI_LEGAL_VERSION,
  dpopTokenExchangeRequestCodec,
  dpopAttemptResultRequestCodec,
  DPOP_GRANT_AUDIENCE,
  DPOP_CONSUMER_SCHEMA_VERSION,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  embedCookieProbeRequestCodec,
  encodeAuthSessionResponse,
  encodeDpopAttemptCreateResponse,
  encodeDpopAttemptResultResponse,
  encodeDpopTokenExchangeSuccess,
  encodeEmbedCookieProbeResponse,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import { build } from 'esbuild';
import { createHash, createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import path from 'node:path';
import { openHostDocument } from '../fixtures/host-document';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../..');
const BUNDLE_PATH = '/__e2e__/daoyuan-applause-external-auth.js';
const TERM_BUNDLE_PATH = '/__e2e__/daoyuan-term-external-auth.js';
const DPOP_FIXTURE_PATH = '/__e2e__/daoyuan-dpop-browser-acceptance.js';
const ATTEMPT_ID = 'a'.repeat(32);
const POLL_SECRET = 's'.repeat(43);
const DPOP_ACCESS_TOKEN = 'access.payload.signature';

test('Tauri widgets open external Auth and resume their embed sessions', async ({ baseURL, page, request }) => {
  test.setTimeout(60_000);
  if (!baseURL) throw new Error('Expected a Playwright baseURL.');
  const appOrigin = new URL(baseURL).origin;
  const [applauseBundle, termBundle] = await Promise.all([
    buildWidgetBundle('applause-widget.ts'),
    buildWidgetBundle('term-widget-runtime.ts'),
  ]);
  let authenticated = false;
  let externalAttemptCompleted = false;

  await page.addInitScript(() => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true,
      value: { abiVersion: 1, invoke: { safeInvoke: () => undefined } },
    });
    const opened: Array<{ href: string; target: string | undefined; args: number }> = [];
    Object.defineProperty(window, '__externalAuthOpens', { configurable: true, value: opened });
    window.open = (...args) => {
      opened.push({ href: String(args[0]), target: args[1], args: args.length });
      return null;
    };
  });
  await page.route(`**${BUNDLE_PATH}`, async (route) => {
    await route.fulfill({ body: applauseBundle, contentType: 'text/javascript; charset=utf-8' });
  });
  await page.route(`**${TERM_BUNDLE_PATH}`, async (route) => {
    await route.fulfill({ body: termBundle, contentType: 'text/javascript; charset=utf-8' });
  });
  // A missing rankings store starts a write cooldown before the embedded
  // character can request sign-in. Keep the real cookie round trip below.
  await page.route('**/api/v1/characters/applause/rankings/weekly', (route) => {
    const now = new Date();
    return route.fulfill({ json: applauseWeeklyResponseCodec.encode({
      asOf: now.toISOString(),
      timezone: 'Asia/Shanghai',
      periods: { week: getBeijingPeriods(now).week },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 0 })),
    }) });
  });
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(authenticated ? {
        authenticated: true,
        profile: { username: 'dao_user', displayName: '道友', avatarUrl: null },
        sessionKey: 'external_auth_e2e_session',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
      } : { authenticated: false }),
    });
  });
  await page.route('**/api/auth/embed/external/attempt', async (route) => {
    const value: unknown = route.request().postDataJSON();
    const returnTo = typeof value === 'object'
      && value !== null
      && 'data' in value
      && typeof value.data === 'object'
      && value.data !== null
      && 'returnTo' in value.data
      && typeof value.data.returnTo === 'string'
      ? value.data.returnTo
      : '/invalid';
    const startUrl = new URL('/api/auth/discord/start', appOrigin);
    startUrl.searchParams.set('surface', 'embed');
    startUrl.searchParams.set('mode', 'external');
    startUrl.searchParams.set('returnTo', returnTo);
    startUrl.searchParams.set('attemptId', ATTEMPT_ID);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(encodeExternalAuthAttemptCreateResponse({
        attemptId: ATTEMPT_ID,
        pollSecret: POLL_SECRET,
        expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
        startUrl: startUrl.toString(),
      })),
    });
  });
  await page.route('**/api/auth/embed/external/attempt/result', async (route) => {
    if (!externalAttemptCompleted) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(encodeExternalAuthAttemptResultResponse({ status: 'pending' })),
      });
      return;
    }
    authenticated = true;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })),
    });
  });

  await openHostDocument(page, `
    <!doctype html>
    <script
      type="module"
      src="${new URL(BUNDLE_PATH, appOrigin).href}"
      data-app-origin="${appOrigin}"
      data-daoyuan-applause
    ></script>
    <daoyuan-applause character-id="2">Applaud</daoyuan-applause>
  `);

  const applause = page.locator('daoyuan-applause');
  await expect(applause).toHaveAttribute('data-state', 'ready');
  await applause.click();

  const authFrame = page.frameLocator('[data-daoyuan-applause-runtime] iframe');
  await expect(authFrame.getByRole('heading', { name: "Sign in to applaud" })).toBeVisible();
  await authFrame.getByRole('checkbox', { name: /I have read and agree to/u }).check();
  await authFrame.getByRole('button', { name: /Sign in with Discord/u }).click();

  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __externalAuthOpens?: unknown[] }).__externalAuthOpens ?? []
  ))).toHaveLength(1);
  const [applauseOpen] = await readExternalAuthOpens(page);
  expect(applauseOpen).toBeDefined();
  const applauseStartUrl = new URL(applauseOpen!.href);
  expect(applauseStartUrl.origin).toBe(appOrigin);
  expect(applauseStartUrl.pathname).toBe('/api/auth/discord/start');
  expect(applauseStartUrl.searchParams.get('mode')).toBe('external');
  expect(applauseStartUrl.searchParams.get('surface')).toBe('embed');
  const applauseReturnTo = applauseStartUrl.searchParams.get('returnTo');
  expect(applauseReturnTo).not.toBeNull();
  const applauseReturnUrl = new URL(applauseReturnTo!, appOrigin);
  expect(applauseReturnUrl.origin).toBe(appOrigin);
  expect(applauseReturnUrl.pathname).toBe('/embed/applause');
  expect(applauseReturnUrl.hash).toMatch(/^#channel=[a-f0-9]{32}$/u);
  expect(applauseOpen).toMatchObject({ target: '_blank', args: 2 });
  expect(applauseOpen!.href).not.toContain(POLL_SECRET);
  await expect(authFrame.getByText(
    /return to TauriTavern/u,
  )).toBeVisible();
  externalAttemptCompleted = true;
  await expect(authFrame.getByRole('heading', { name: "Sign in to applaud" })).toBeHidden();

  authenticated = false;
  externalAttemptCompleted = false;
  await openHostDocument(page, `
    <!doctype html>
    <script
      type="module"
      src="${new URL(TERM_BUNDLE_PATH, appOrigin).href}"
    ></script>
  `);
  await page.waitForFunction(() => Boolean(customElements.get('dao-modal-frame')));
  const termEmbedPath = '/embed/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
  await expect.poll(async () => (await request.get(termEmbedPath)).status()).toBe(200);
  await page.evaluate((src) => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement & {
      loadTrusted(href: string): boolean;
    };
    document.body.append(frame);
    if (!frame.loadTrusted(src)) throw new Error('Term frame rejected trusted embed URL');
  }, `${appOrigin}${termEmbedPath}`);

  const termFrameHost = page.locator('dao-modal-frame');
  await expect(termFrameHost).toHaveAttribute('data-frame-ready', 'true');
  const termFrame = page.frameLocator('dao-modal-frame iframe');
  await termFrame.getByRole('button', { name: "Applaud 林若悠" }).click();
  await expect(termFrame.getByRole('heading', { name: "Sign in to applaud" })).toBeVisible();
  await termFrame.getByRole('checkbox', { name: /I have read and agree to/u }).check();
  await termFrame.getByRole('button', { name: /Sign in with Discord/u }).click();

  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __externalAuthOpens?: unknown[] }).__externalAuthOpens ?? []
  ))).toHaveLength(1);
  const [termOpen] = await readExternalAuthOpens(page);
  expect(termOpen).toBeDefined();
  const termStartUrl = new URL(termOpen!.href);
  expect(termStartUrl.origin).toBe(appOrigin);
  expect(termStartUrl.pathname).toBe('/api/auth/discord/start');
  expect(termStartUrl.searchParams.get('mode')).toBe('external');
  expect(termStartUrl.searchParams.get('surface')).toBe('embed');
  expect(termStartUrl.searchParams.get('returnTo'))
    .toBe('/embed/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  expect(termOpen).toMatchObject({ target: '_blank', args: 2 });
  externalAttemptCompleted = true;
  await expect(termFrame.getByRole('heading', { name: "Sign in to applaud" })).toBeHidden();
});

for (const scenario of ['wiki', 'workshop'] as const) {
  const consumerPolicyId = scenario === 'wiki'
    ? WIKI_APPLAUSE_CONSUMER_POLICY_ID
    : WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID;
  const resourcePath = scenario === 'wiki'
    ? '/api/v1/characters/applause/quota?characterId=2'
    : '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact';

  test(`${scenario} consumer binds real browser DPoP with fixture OAuth after a Cookie miss`, async ({
    baseURL,
    context,
    page,
  }) => {
    if (!baseURL) throw new Error('Expected a Playwright baseURL.');
    const appOrigin = new URL(baseURL).origin;
    const fixtureBundle = await buildE2eBundle('e2e/fixtures/dpop-browser-acceptance.ts');
    const protectedRequests: import('@playwright/test').Request[] = [];
    const exchangeProofs: string[] = [];
    let boundAttempt: BoundDpopAttemptEnvelope | undefined;

    await context.addInitScript(() => {
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        value: undefined,
      });
    });
    await context.route(`**${DPOP_FIXTURE_PATH}`, async (route) => {
      await route.fulfill({ body: fixtureBundle, contentType: 'text/javascript; charset=utf-8' });
    });
    // The document is top-level with an embedded facade surface; this does not prove
    // native third-party iframe storage survival after an app cold restart.
    const fixturePage = scenario === 'wiki' ? '/__e2e__/dpop' : '/workshop/__e2e__/dpop';
    await context.route(`${appOrigin}${fixturePage}`, async (route) => {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fixture OAuth DPoP acceptance</title>' });
    });
    await context.route('**/api/auth/logout', async (route) => {
      await route.fulfill({ status: 204 });
    });
    await context.route('**/api/auth/session', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'unknown',
        })),
      });
    });
    await context.route('**/api/auth/embed/cookie-probe', async (route) => {
      const decoded = embedCookieProbeRequestCodec.safeDecode(
        route.request().postDataJSON() as unknown,
      );
      if (!decoded.success) {
        await route.fulfill({ status: 400 });
        return;
      }
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(encodeEmbedCookieProbeResponse(
          decoded.data.data.operation === 'issue'
            ? { operation: 'issued', challenge: 'c'.repeat(43) }
            : { operation: 'confirmed', cookieRoundTrip: 'unavailable' },
        )),
      });
    });
    await context.route('**/api/auth/dpop/attempt', async (route) => {
      const decoded = boundDpopAttemptCodec.currentSchema.safeParse(
        route.request().postDataJSON() as unknown,
      );
      if (!decoded.success) {
        await route.fulfill({ status: 400 });
        return;
      }
      boundAttempt = decoded.data;
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(encodeDpopAttemptCreateResponse({
          attempt: decoded.data,
          pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          startUrl: `${appOrigin}/api/auth/discord/start`
            + `?mode=dpop&attemptId=${decoded.data.data.attemptId}`,
        })),
      });
    });
    await context.route('**/api/auth/dpop/attempt/result', async (route) => {
      const decoded = dpopAttemptResultRequestCodec.currentSchema.safeParse(
        route.request().postDataJSON() as unknown,
      );
      if (!decoded.success) {
        await route.fulfill({ status: 400 });
        return;
      }
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(encodeDpopAttemptResultResponse({
          status: 'succeeded',
          attempt: decoded.data.data.attempt,
          grant: dpopGrant(decoded.data.data.attempt.data.jkt),
        })),
      });
    });
    await context.route('**/api/auth/dpop/token', async (route) => {
      const decoded = dpopTokenExchangeRequestCodec.safeDecode(
        route.request().postDataJSON() as unknown,
      );
      if (!decoded.success) {
        await route.fulfill({ status: 400 });
        return;
      }
      const exchangeProof = await route.request().headerValue('dpop');
      if (!exchangeProof) {
        await route.fulfill({ status: 400 });
        return;
      }
      expect(decoded.data.data.consumerPolicyId).toBe(consumerPolicyId);
      exchangeProofs.push(exchangeProof);
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(encodeDpopTokenExchangeSuccess({
          consumerPolicyId: decoded.data.data.consumerPolicyId,
          tokenType: 'DPoP',
          accessToken: DPOP_ACCESS_TOKEN,
          expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        })),
      });
    });
    await context.route(`${appOrigin}${resourcePath}`, async (route) => {
      protectedRequests.push(route.request());
      await route.fulfill({ status: 204 });
    });

    await page.goto(fixturePage);
    await page.setContent(`
      <!doctype html>
      <script type="module" src="${new URL(DPOP_FIXTURE_PATH, appOrigin).href}"></script>
    `);
    await page.waitForFunction(() => (
      typeof (window as Window & {
        runDpopBrowserAcceptance?: unknown;
      }).runDpopBrowserAcceptance === 'function'
    ));
    const result = await page.evaluate(async (selectedScenario) => {
      const runner = window.runDpopBrowserAcceptance;
      if (!runner) throw new Error('DPoP browser fixture did not initialize.');
      return runner(selectedScenario);
    }, scenario);

    expect(result.resourceStatus).toBe(204);
    expect(result.keyExtractable).toBe(false);
    expect(result.fullSessionAuthenticated).toBe(false);
    expect(boundAttempt).toMatchObject({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
      data: {
        consumerPolicyId,
        jkt: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
      },
    });
    const openedUrl = new URL(result.openedUrl);
    expect(openedUrl.origin).toBe(appOrigin);
    expect(openedUrl.pathname).toBe('/api/auth/discord/start');
    expect([...openedUrl.searchParams.keys()].sort()).toEqual(['attemptId', 'mode']);
    expect(openedUrl.searchParams.get('mode')).toBe('dpop');
    expect(openedUrl.searchParams.get('attemptId')).toBe(boundAttempt?.data.attemptId);

    expect(protectedRequests).toHaveLength(1);
    const protectedRequest = protectedRequests[0]!;
    const protectedUrl = new URL(protectedRequest.url());
    expect(protectedRequest.method()).toBe('GET');
    expect(protectedUrl.href).toBe(`${appOrigin}${resourcePath}`);
    const authorization = await protectedRequest.headerValue('authorization');
    const proof = await protectedRequest.headerValue('dpop');
    expect(authorization).toBe(`DPoP ${DPOP_ACCESS_TOKEN}`);
    expect(proof).not.toBeNull();

    const [encodedHeader, encodedPayload, encodedSignature] = proof!.split('.');
    const header: unknown = decodeJwtPart(encodedHeader);
    const payload: unknown = decodeJwtPart(encodedPayload);
    expect(header).toMatchObject({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: {
        kty: 'EC',
        crv: 'P-256',
        x: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
        y: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
      },
    });
    expect(payload).toMatchObject({
      htm: 'GET',
      htu: new URL(resourcePath, appOrigin).origin + new URL(resourcePath, appOrigin).pathname,
      ath: createHash('sha256').update(DPOP_ACCESS_TOKEN).digest('base64url'),
      jti: expect.any(String),
      iat: expect.any(Number),
    });
    expect(Buffer.from(encodedSignature ?? '', 'base64url')).toHaveLength(64);
    if (
      !header
      || typeof header !== 'object'
      || !('jwk' in header)
      || !header.jwk
      || typeof header.jwk !== 'object'
    ) throw new Error('Expected a public DPoP JWK.');
    expect(verify(
      'sha256',
      Buffer.from(`${encodedHeader}.${encodedPayload}`),
      {
        key: createPublicKey({ key: header.jwk as JsonWebKey, format: 'jwk' }),
        dsaEncoding: 'ieee-p1363',
      },
      Buffer.from(encodedSignature ?? '', 'base64url'),
    )).toBe(true);
    expect(createHash('sha256').update(JSON.stringify(header.jwk)).digest('base64url'))
      .toBe(boundAttempt?.data.jkt);

    expect(result.persistedValues.join('\n')).not.toContain(DPOP_ACCESS_TOKEN);
    expect(result.persistedValues.join('\n')).not.toContain('p'.repeat(43));

    await page.close();
    const rebuiltPage = await context.newPage();
    await rebuiltPage.goto(fixturePage);
    await rebuiltPage.setContent(`
      <!doctype html>
      <script type="module" src="${new URL(DPOP_FIXTURE_PATH, appOrigin).href}"></script>
    `);
    await rebuiltPage.waitForFunction(() => (
      typeof window.startDpopBrowserRestoreAcceptance === 'function'
      && typeof window.finishDpopBrowserRestoreAcceptance === 'function'
    ));
    const restored = await rebuiltPage.evaluate(async (selectedScenario) => {
      const runner = window.startDpopBrowserRestoreAcceptance;
      if (!runner) throw new Error('DPoP restore fixture did not initialize.');
      return runner(selectedScenario);
    }, scenario);

    expect(restored).toMatchObject({
      authorizationCount: 2,
      fullSessionAuthenticated: false,
      broadcastChannelUnavailable: true,
      generation: result.generation,
      keyExtractable: false,
      restoredSignatureValid: true,
    });
    expect(exchangeProofs).toHaveLength(1);

    const converged = await rebuiltPage.evaluate(async () => {
      const runner = window.finishDpopBrowserRestoreAcceptance;
      if (!runner) throw new Error('DPoP restore continuation did not initialize.');
      return runner();
    });
    expect(converged).toMatchObject({
      resourceStatus: 204,
      authorizationCountAfterCleanup: 0,
      storedSchemaVersion: 2,
      fullSessionAuthenticated: false,
    });
    if (scenario === 'workshop') {
      expect(converged).toMatchObject({
        resourceStatusAfterLogout: 401,
        credentialCleared: true,
      });
    }
    expect(converged.operationGeneration).not.toBe(result.generation);
    expect(exchangeProofs).toHaveLength(2);
    expect(protectedRequests).toHaveLength(2);

    const exchangePayloads = exchangeProofs.map((value) => (
      decodeJwtPart(value.split('.')[1])
    ));
    expect(exchangePayloads).toEqual([
      expect.objectContaining({
        htm: 'POST',
        htu: `${appOrigin}/api/auth/dpop/token`,
        jti: expect.any(String),
        iat: expect.any(Number),
      }),
      expect.objectContaining({
        htm: 'POST',
        htu: `${appOrigin}/api/auth/dpop/token`,
        jti: expect.any(String),
        iat: expect.any(Number),
      }),
    ]);
    expect(exchangePayloads.every((payload) => (
      typeof payload === 'object'
      && payload !== null
      && !('ath' in payload)
    ))).toBe(true);
    expect((exchangePayloads[0] as { jti: string }).jti)
      .not.toBe((exchangePayloads[1] as { jti: string }).jti);
  });

}

function buildWidgetBundle(entryPoint: string): Promise<string> {
  return buildBrowserBundle(
    path.join(REPOSITORY_ROOT, 'apps/scripts/src/entrypoints', entryPoint),
    entryPoint,
  );
}

function buildE2eBundle(entryPoint: string): Promise<string> {
  return buildBrowserBundle(path.join(REPOSITORY_ROOT, entryPoint), entryPoint);
}

async function buildBrowserBundle(entryPoint: string, label: string): Promise<string> {
  const result = await build({
    absWorkingDir: REPOSITORY_ROOT,
    bundle: true,
    entryPoints: [entryPoint],
    format: 'esm',
    minify: false,
    sourcemap: false,
    target: 'es2022',
    write: false,
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error(`Failed to build the ${label} browser fixture.`);
  return output.text;
}

async function readExternalAuthOpens(page: import('@playwright/test').Page) {
  return page.evaluate(() => (
    (window as Window & {
      __externalAuthOpens?: Array<{ href: string; target: string; args: number }>;
    }).__externalAuthOpens ?? []
  ));
}

function decodeJwtPart(value: string | undefined): unknown {
  if (!value) return null;
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
}

function encodeJwtPart(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function dpopGrant(jkt: string): string {
  const issuedAt = Math.floor(Date.now() / 1_000);
  return [
    encodeJwtPart({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encodeJwtPart({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:development',
      aud: DPOP_GRANT_AUDIENCE,
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      consumerPolicyIds: [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
      cnf: { jkt },
    }),
    'signature',
  ].join('.');
}
