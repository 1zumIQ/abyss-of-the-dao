import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startCookieAuthFixture } from '../fixtures/cookie-auth-server';

const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function proofHeader(proof: string): { alg: string; jwk: Record<string, string> } {
  return JSON.parse(Buffer.from(proof.split('.')[0]!, 'base64url').toString('utf8')) as {
    alg: string;
    jwk: Record<string, string>;
  };
}

/** A well-formed proof for this request from a key the credential is not bound to. */
function wrongKeyProof(accessToken: string, htu: string): string {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const { x } = publicKey.export({ format: 'jwk' });
  const input = `${base64Url({ typ: 'dpop+jwt', alg: 'Ed25519', jwk: { kty: 'OKP', crv: 'Ed25519', x } })}.${base64Url({
    jti: 'w'.repeat(22),
    htm: 'GET',
    htu,
    iat: Math.floor(Date.now() / 1_000),
    ath: createHash('sha256').update(accessToken, 'ascii').digest('base64url'),
  })}`;
  return `${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}`;
}

const parents = [{
  name: 'a nonsecure HTTP parent uses the Ed25519 fallback',
  http: true,
  expected: {
    alg: 'Ed25519', kty: 'OKP', secureContext: false, nativeSubtle: false,
    keyKind: 'fallback', keyExtractable: null, storedSchemaVersion: 3,
  },
}, {
  name: 'a secure HTTPS parent keeps native ES256',
  http: false,
  expected: {
    alg: 'ES256', kty: 'EC', secureContext: true, nativeSubtle: true,
    keyKind: 'native', keyExtractable: false, storedSchemaVersion: 2,
  },
}] as const;

for (const scenario of ['wiki', 'workshop'] as const) {
  for (const parent of parents) {
    test(`${scenario}: between nonsecure and secure parents, ${parent.name}`, async ({ context, page }) => {
      const fixture = await startCookieAuthFixture(true, { consumer: scenario, httpHost: true });
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await context.addInitScript(() => {
        Object.defineProperty(Document.prototype, 'hasStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(Document.prototype, 'requestStorageAccess', { configurable: true, value: undefined });
      });
      try {
        await page.goto(`${parent.http ? fixture.httpHostOrigin! : fixture.hostOrigin}/host`);
        const embed = page.frameLocator('iframe[title="Wiki login"]');
        await expect(embed.getByRole('heading', { name: 'Wiki sign-in' })).toBeVisible();
        const frame = () => page.frames().find((candidate) => candidate.url().startsWith(fixture.authOrigin))!;

        await embed.getByRole('checkbox', { name: 'I have read and agree to the current terms' }).check();
        await embed.getByRole('button', { name: 'Sign in with Discord', exact: true }).click();
        const opened = context.waitForEvent('page');
        await embed.getByRole('button', { name: 'Continue Discord sign-in', exact: true }).click();
        const popup = await opened;
        await popup.getByRole('link', { name: 'Authorize Discord' }).click();
        await expect(popup.getByRole('heading', { name: 'Discord connected' })).toBeVisible();
        await expect(embed.getByRole('status')).toContainText('Connected: Discord');

        const { alg, kty, ...stored } = parent.expected;
        const connected = await frame().evaluate(() => window.readEmbeddedDpopEvidence!());
        expect(connected).toMatchObject({
          ...stored,
          embedded: true,
          credentialPresent: true,
          fullSessionAuthenticated: false,
          fallbackSeedInWebStorageOrUrl: false,
        });

        // Bound OAuth, grant exchange and a protected resource, with this key's own algorithm.
        await embed.getByRole('button', { name: 'Request protected resource' }).click();
        await expect(embed.getByText('Resource response: 204', { exact: true })).toBeVisible();
        const resourcePath = scenario === 'wiki'
          ? '/api/v1/characters/applause/quota'
          : '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact';
        const resourceUrl = `${fixture.authOrigin}${resourcePath}${scenario === 'wiki' ? '?characterId=2' : ''}`;
        const resource = fixture.evidence.find((entry) => entry.path === resourcePath && entry.status === 204)!;
        const header = proofHeader(resource.dpop!);
        expect(header.alg).toBe(alg);
        expect(header.jwk.kty).toBe(kty);
        expect(header.jwk).not.toHaveProperty('d');
        const exchange = fixture.evidence.find((entry) => entry.path === '/api/auth/dpop/token' && entry.status === 200);
        expect(exchange).toBeDefined();

        // Replay of the exact browser proof.
        const replay = await context.request.get(resourceUrl, {
          headers: { Authorization: resource.authorization!, DPoP: resource.dpop! },
        });
        expect(replay.status()).toBe(401);

        // A valid signature from a key the access token is not bound to.
        const accessToken = resource.authorization!.slice('DPoP '.length);
        const wrongKey = await context.request.get(resourceUrl, {
          headers: {
            Authorization: resource.authorization!,
            DPoP: wrongKeyProof(accessToken, `${fixture.authOrigin}${resourcePath}`),
          },
        });
        expect(wrongKey.status()).toBe(401);

        // Reload restores the same durable credential, and the next proof is fresh.
        await popup.close();
        await page.reload();
        await expect(embed.getByRole('status')).toContainText('Connected: Discord');
        expect(await frame().evaluate(() => window.readEmbeddedDpopEvidence!())).toMatchObject({
          ...stored,
          generation: connected.generation,
          credentialPresent: true,
          fullSessionAuthenticated: false,
        });
        await embed.getByRole('button', { name: 'Request protected resource' }).click();
        await expect(embed.getByText('Resource response: 204', { exact: true })).toBeVisible();
        const proofs = fixture.evidence.filter((entry) => entry.path === resourcePath && entry.status === 204);
        expect(proofs).toHaveLength(2);
        expect(proofs[1]!.dpop).not.toBe(proofs[0]!.dpop);
        expect(proofHeader(proofs[1]!.dpop!).jwk).toEqual(header.jwk);

        // Logout removes the key and returns to the anonymous record.
        await embed.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(embed.getByRole('button', { name: 'Sign in with Discord', exact: true })).toBeVisible();
        expect(await frame().evaluate(() => window.readEmbeddedDpopEvidence!())).toMatchObject({
          credentialPresent: false,
          keyKind: null,
          authorizationCount: 0,
          storedSchemaVersion: 2,
          fullSessionAuthenticated: false,
        });
        await embed.getByRole('button', { name: 'Request protected resource' }).click();
        await expect(embed.getByText('Resource response: 401', { exact: true })).toBeVisible();
        await page.reload();
        await expect(embed.getByRole('status')).toHaveText('Not signed in');

        expect(fixture.errors).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await fixture.stop();
      }
    });
  }
}
