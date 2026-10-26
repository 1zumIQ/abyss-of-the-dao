import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const fixtureUrl = new URL('../../../e2e/fixtures/cookie-auth-server.ts', import.meta.url).href;

function runFixture(script: string, env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--input-type=module', '--eval', `
      import assert from 'node:assert/strict';
      import { startCookieAuthFixture } from ${JSON.stringify(fixtureUrl)};
      ${script}
    `,
  ], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 30_000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
}

describe('cookie auth fixture lifecycle', () => {
  it('reuses browser variants and TLS while keeping server state and cleanup isolated', () => {
    runFixture(`
      import { request } from 'node:https';
      import { existsSync, readFileSync } from 'node:fs';
      import { dirname } from 'node:path';
      import { createRequire } from 'node:module';
      const wikiRequire = createRequire(new URL('./apps/wiki/package.json', ${JSON.stringify(new URL('../../../', import.meta.url).href)}));
      const { DAOYUAN_WIKI_LEGAL_VERSION, decodeAuthSessionResponse, encodeDiscordAuthStartRequest } = await import(wikiRequire.resolve('@daoyuan/auth/contracts'));
      async function fetchFixture(fixture, route, options = {}) {
        const ca = readFileSync(fixture.certificatePath);
        return new Promise((resolve, reject) => {
          const outgoing = request(new URL(route, fixture.authOrigin), { ca, agent: false, family: 4, ...options }, (response) => {
            const chunks = [];
            response.on('data', chunk => chunks.push(chunk));
            response.on('error', reject);
            response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }));
          });
          outgoing.on('error', reject);
          outgoing.end(options.body);
        });
      }
      const fixtures = [];
      try {
        for (const options of [{}, { consumer: 'wiki' }, { consumer: 'workshop', workshopReact: true }, {}]) {
          fixtures.push(await startCookieAuthFixture(false, options));
        }
        const [cookie, dpop, workshop, repeatedCookie] = fixtures;
        assert.equal(new Set(fixtures.map(fixture => fixture.authOrigin)).size, fixtures.length);
        assert.equal(new Set(fixtures.map(fixture => fixture.certificatePath)).size, fixtures.length);
        for (const fixture of fixtures) {
          assert.deepEqual(readFileSync(fixture.certificatePath), readFileSync(cookie.certificatePath));
        }
        const bundles = await Promise.all(fixtures.map(fixture => fetchFixture(fixture, '/browser.js')));
        for (const bundle of bundles) {
          assert.equal(bundle.status, 200);
          assert.equal(bundle.headers['content-type'], 'text/javascript');
          assert.ok(bundle.body.length > 0);
        }
        assert.equal(new Set(bundles.slice(0, 3).map(bundle => bundle.body)).size, 3);
        assert.equal(bundles[0].body, bundles[3].body);
        assert.equal((await fetchFixture(cookie, '/browser.css')).body, '');
        assert.ok((await fetchFixture(workshop, '/browser.css')).body.length > 0);

        const start = await fetchFixture(cookie, '/api/auth/discord/start', {
          method: 'POST',
          headers: { origin: cookie.authOrigin, 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ request: JSON.stringify(encodeDiscordAuthStartRequest({
            surface: 'settings', mode: 'redirect', returnTo: '/v52', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
          })) }).toString(),
        });
        assert.equal(start.status, 303);
        const provider = new URL(start.headers.location);
        assert.equal(provider.origin, cookie.hostOrigin);
        assert.equal(new URL(provider.searchParams.get('redirect_uri')).origin, cookie.authOrigin);
        await fetchFixture(cookie, provider.href);
        assert.equal(cookie.providerNavigations.length, 1);
        const callback = new URL(provider.searchParams.get('redirect_uri'));
        callback.searchParams.set('state', provider.searchParams.get('state'));
        callback.searchParams.set('code', 'fixture_authorization_code');
        const complete = await fetchFixture(cookie, callback.href, {
          headers: { cookie: start.headers['set-cookie'].map(value => value.split(';')[0]).join('; ') },
        });
        assert.equal(complete.status, 200);
        assert.equal(cookie.providerRequests.length, 2);
        assert.equal(cookie.evidence.length, 2);
        for (const fixture of [dpop, workshop, repeatedCookie]) {
          assert.deepEqual(fixture.evidence, []);
          assert.deepEqual(fixture.providerNavigations, []);
          assert.deepEqual(fixture.providerRequests, []);
        }

        const sessionHeaders = { cookie: complete.headers['set-cookie'].map(value => value.split(';')[0]).join('; ') };
        const ownSession = await fetchFixture(cookie, '/api/auth/session', { headers: sessionHeaders });
        const otherSession = await fetchFixture(repeatedCookie, '/api/auth/session', { headers: sessionHeaders });
        assert.equal(decodeAuthSessionResponse(JSON.parse(ownSession.body)).authenticated, true);
        assert.equal(decodeAuthSessionResponse(JSON.parse(otherSession.body)).authenticated, false);

        await cookie.stop();
        fixtures.shift();
        assert.equal(existsSync(dirname(cookie.certificatePath)), false);
        await assert.rejects(fetchFixture(repeatedCookie, cookie.authOrigin + '/browser.js'), { code: 'ECONNREFUSED' });
        assert.equal((await fetchFixture(repeatedCookie, '/browser.js')).status, 200);
        for (const fixture of fixtures) assert.deepEqual(fixture.errors, []);
      } finally {
        await Promise.all(fixtures.map(fixture => fixture.stop()));
        for (const fixture of fixtures) assert.equal(existsSync(dirname(fixture.certificatePath)), false);
      }
    `);
  });

  it('cleans up an early OpenSSL failure and allows a later start to recover', () => {
    const directory = mkdtempSync(join(tmpdir(), 'daoyuan-cookie-auth-failure-'));
    try {
      runFixture(`
        import { readdirSync } from 'node:fs';
        await assert.rejects(startCookieAuthFixture(), { code: 'ENOENT' });
        assert.deepEqual(readdirSync(process.env.TMPDIR).filter(name => name.startsWith('daoyuan-cookie-auth-')), []);
        process.env.PATH = ${JSON.stringify(process.env.PATH)};
        const recovered = await startCookieAuthFixture();
        await recovered.stop();
        assert.deepEqual(readdirSync(process.env.TMPDIR).filter(name => name.startsWith('daoyuan-cookie-auth-')), []);
      `, { PATH: join(directory, 'missing-bin'), TMPDIR: directory });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}, 35_000);
