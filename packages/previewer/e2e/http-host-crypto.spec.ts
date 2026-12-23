import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer as createHttpServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';
import type { CardManifestDataV1 } from '@daoyuan/domain/card-manifest';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import {
  projectWorkshopTavernRegexObservableV1,
  workshopTavernObservableHashPayloadV1,
  workshopTavernSnapshotSchemaV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/domain/tavern';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { build } from 'esbuild';

import type { HttpHostCryptoInput, HttpHostCryptoResult } from './fixtures/http-host-crypto/page';

const HOST = 'tavern-host.invalid';
const FRAME = 'workshop-frame.invalid';
const KEY_ID = 'http-host-crypto-v1';
const CARD_NAME = 'HTTP Host Crypto Card';
const ENTRY_ID = 'daoyuan.regex.http_host';

test.use({
  ignoreHTTPSErrors: true,
  // Both names are loopback aliases, which a proxy from the environment cannot
  // reach. Headless Chromium still used HTTPS_PROXY with --no-proxy-server.
  launchOptions: { args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1, MAP ${FRAME} 127.0.0.1`, '--proxy-server=direct://'] },
});

const regex: WorkshopTavernRegexV1 = {
  id: '01890d57-02d8-4cc1-98a1-000000000001',
  scriptName: 'HTTP host regex',
  enabled: true,
  findRegex: 'HTTP_HOST',
  replaceString: 'matched',
  trimStrings: [],
  source: { userInput: true, aiOutput: false, slashCommand: false, worldInfo: false, reasoning: false },
  destination: { display: false, prompt: true },
  runOnEdit: false,
  minDepth: null,
  maxDepth: null,
};

/** The canonical V1 snapshot bytes, which had no Envelope. */
function snapshotBase64(snapshotId: string, regexes: readonly WorkshopTavernRegexV1[]): string {
  return Buffer.from(canonicalizeJson(workshopTavernSnapshotSchemaV1.parse({
    snapshotId,
    cardName: CARD_NAME,
    installation: null,
    componentSelection: null,
    worldbookEntries: [],
    regexes: regexes.map((value, index) => ({ sourceId: `source-${index + 1}`, managed: null, regex: value })),
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
    },
    environment: {
      runtime: { sillyTavernVersion: '1.18.0', tavernHelperVersion: '4.8.19' },
      regexExecution: { extensionEnabled: true, characterAllowed: true, activePreset: null },
      extensions: [],
    },
    diagnostics: [],
  }))).toString('base64');
}

/** Signs with Node so the fixture stays independent of the browser path under test. */
async function createFixture() {
  const observable = canonicalizeJson(
    workshopTavernObservableHashPayloadV1(projectWorkshopTavernRegexObservableV1(regex)),
  );
  const manifest: CardManifestDataV1 = {
    coreVersion: '5.2.0',
    source: {
      catalogVersion: 'v52',
      formalName: CARD_NAME,
      aliases: [],
      contentHash: `sha256:${'f'.repeat(64)}`,
    },
    components: [{
      id: 'daoyuan.core',
      displayName: 'Core',
      description: '',
      required: true,
      memberEntryIds: [ENTRY_ID],
      dependencies: {},
      conflicts: {},
    }],
    entries: [{
      entryId: ENTRY_ID,
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: regex.id,
        sourceName: regex.scriptName,
        contentHash: `sha256:${'e'.repeat(64)}`,
        tavernObservableHash: `sha256:${createHash('sha256').update(observable, 'utf8').digest('hex')}`,
      },
    }],
  };
  const directory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  const indexIdentity = await identifyRegistryIndex({
    schemaVersion: 3,
    openingDirectory: openingDirectoryLocator(directory),
    cardManifests: [manifest],
    packages: [],
  });
  const keyPair = generateKeyPairSync('ed25519');
  const createdAt = Date.now() - 60_000;
  const unsigned = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: new Date(createdAt).toISOString(),
    expiresAt: new Date(createdAt + REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS).toISOString(),
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: { algorithm: 'Ed25519', keyId: KEY_ID, value: 'A'.repeat(86) },
  } as const;
  const signature = sign(null, createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes, keyPair.privateKey);
  const descriptorBytes = encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, {
    ...unsigned,
    signature: { ...unsigned.signature, value: signature.toString('base64url') },
  }).bytes;
  return {
    rawPublicKey: [...keyPair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)],
    input: {
      descriptorBase64: Buffer.from(descriptorBytes).toString('base64'),
      indexBase64: Buffer.from(indexIdentity.bytes).toString('base64'),
      snapshots: [
        { snapshotId: 'snapshot_minimal', snapshotBase64: snapshotBase64('snapshot_minimal', []) },
        { snapshotId: 'snapshot_matched', snapshotBase64: snapshotBase64('snapshot_matched', [regex]) },
      ],
    } satisfies HttpHostCryptoInput,
  };
}

async function bundleFixtures(rawPublicKey: readonly number[]) {
  const directory = fileURLToPath(new URL('./fixtures/http-host-crypto/', import.meta.url));
  const result = await build({
    absWorkingDir: directory,
    bundle: true,
    conditions: ['cloudflare'],
    define: {
      'process.env': '{}',
      'process.env.NODE_ENV': JSON.stringify('production'),
      FIXTURE_KEY_ID: JSON.stringify(KEY_ID),
      FIXTURE_RAW_PUBLIC_KEY: JSON.stringify(rawPublicKey),
    },
    entryPoints: ['page.ts', 'worker.ts'],
    format: 'iife',
    outdir: 'out',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  const text = (name: string) => result.outputFiles.find((file) => path.basename(file.path) === name)!.text;
  return { page: text('page.js'), worker: text('worker.js') };
}

const servers: Server[] = [];
let input: HttpHostCryptoInput;
let httpPort: number;
let httpsPort: number;

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

test.beforeAll(async () => {
  const fixture = await createFixture();
  input = fixture.input;
  const bundles = await bundleFixtures(fixture.rawPublicKey);
  const certificateDirectory = await mkdtemp(path.join(tmpdir(), 'daoyuan-http-host-crypto-'));
  const keyPath = path.join(certificateDirectory, 'key.pem');
  const certPath = path.join(certificateDirectory, 'certificate.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', `/CN=${FRAME}`, '-keyout', keyPath, '-out', certPath,
  ], { stdio: 'ignore' });
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
  await rm(certificateDirectory, { recursive: true, force: true });

  const html = (body: string) => `<!doctype html><html lang="en"><head><title>Fixture</title></head><body>${body}</body></html>`;
  const parent: RequestListener = (_request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(html(`<iframe title="Workshop" src="https://${FRAME}:${httpsPort}/frame"></iframe>`));
  };
  httpPort = await listen(createHttpServer(parent));
  httpsPort = await listen(createHttpsServer({ key, cert }, (request, response) => {
    if (request.url === '/frame') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(html('<script src="/page.js"></script>'));
    } else if (request.url === '/page.js' || request.url === '/worker.js') {
      response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      response.end(request.url === '/page.js' ? bundles.page : bundles.worker);
    } else if (request.url === '/parent') {
      parent(request, response);
    } else {
      response.writeHead(204).end();
    }
  }));
});

test.afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => { server.close(resolve); })));
});

async function run(page: Page, parentUrl: string): Promise<HttpHostCryptoResult> {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(parentUrl);
  const frame = page.frames().find((candidate) => candidate.url().endsWith('/frame'));
  if (!frame) throw new Error('Expected the Workshop frame');
  await frame.waitForFunction(() => typeof window.runHttpHostCrypto === 'function');
  const result = await frame.evaluate((value) => window.runHttpHostCrypto(value), input);
  expect(pageErrors).toEqual([]);
  return result;
}

const cardState = (result: HttpHostCryptoResult, snapshotId: string) => {
  const response = result.responses[snapshotId];
  if (response?.kind !== 'state') throw new Error(`Expected ${snapshotId} state, got ${JSON.stringify(response)}`);
  return response.state.card;
};

test('an HTTP host accepts the Registry and identifies Tavern snapshots in a real Worker', async ({ page }) => {
  const http = await run(page, `http://${HOST}:${httpPort}/`);
  expect({ frame: http.frameSecureContext, worker: http.workerContext }).toEqual({
    frame: false,
    worker: { secureContext: false, nativeSubtle: false },
  });
  expect(http.responses.bootstrap?.kind).toBe('state');

  // The control changes only the outer host's scheme, as the original reproduction did.
  const https = await run(page, `https://${FRAME}:${httpsPort}/parent`);
  expect({ frame: https.frameSecureContext, worker: https.workerContext }).toEqual({
    frame: true,
    worker: { secureContext: true, nativeSubtle: true },
  });

  for (const snapshotId of ['snapshot_minimal', 'snapshot_matched']) {
    expect(cardState(http, snapshotId), snapshotId).toMatchObject({
      status: 'exact', coreVersion: '5.2.0',
      bundleControls: { bundles: [{ packageId: 'dlc:daoyuan.workshop_character_pool', installed: false }] },
    });
    expect(cardState(http, snapshotId), snapshotId).toEqual(cardState(https, snapshotId));
  }
});
