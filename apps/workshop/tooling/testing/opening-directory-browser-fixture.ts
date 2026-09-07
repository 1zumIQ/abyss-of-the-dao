/** CLI-only loopback publication fixture. Never imported by application routes. */
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build } from 'esbuild';

import type { OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@/modules/registry/domain/opening-directory';
import { identifyRegistryIndex, registryIndexWireSchemaV2 } from '@/modules/registry/domain/snapshot-index';
import { createMaterializedRegistryReader } from '@/modules/registry/server/materialized-registry-reader';
import { createMaterializedOpeningDirectoryReader } from '@/modules/registry/server/materialized-opening-directory';
import { createWorkshopOpeningDirectoryHttpHandler } from '@/modules/registry/server/opening-directory-http';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@/modules/registry/server/publication/signer';

const host = '127.0.0.1';
const port = 18766;
const origin = `http://${host}:${port}`;
// The private test adapter resolves this authenticated HTTPS namespace only to fixed local bytes.
const contentBaseUrl = 'https://opening-directory-browser-fixture.invalid/';
const keyId = 'opening-directory-browser-fixture-v1';
const publisherId = `pub_v1_${'1'.repeat(32)}`;
const entryId = (number: number) => `entry_018f0000-0000-7000-8000-${number.toString(16).padStart(12, '0')}`;
const releases: Parameters<typeof buildOpeningDirectory>[0] = [
  {
    packageId: `mod:${publisherId}.qingqiu_openings`, version: '1.0.0', displayName: '青丘开局合集（本地测试）',
    openingPresets: {
      [entryId(1)]: {displayName: '青丘来客', scope: 'complete', values: {
        mode: 'normal', protagonist: {name: '林青', gender: '女', race: '狐族', identity: '青丘散修', realm: '筑基初期', spiritRoot: '火灵根', appearance: '青衣素净，腰间系着一枚旧玉。', fortunes: [{name: '天生剑骨', description: '剑道修行更为顺遂。'}], techniques: [{name: '归元诀', description: '凝气归元的基础功法。', proficiency: 0}]},
        companions: [{name: '苏晚', gender: '女', race: '人族', realm: '筑基后期', personality: '温和谨慎'}],
        opening: {kind: 'fixed', text: '暮色渐深，你来到青丘山门前。腰间旧玉微微发暖，一封未署名的请帖落在石阶上。'},
      }},
      [entryId(2)]: {displayName: '剑修气运', scope: 'partial', values: {protagonist: {fortunes: [{name: '剑心通明', description: '心境澄明，更容易领悟剑意。'}]}}},
      [entryId(3)]: {displayName: '丹师修行', scope: 'partial', values: {protagonist: {techniques: [{name: '青灯丹诀', description: '以心火温养丹炉的入门法诀。', proficiency: 0}]}}},
    } satisfies Record<string, OpeningPresetContent>,
    openingPresetOrder: [entryId(1), entryId(2), entryId(3)],
  },
  {
    packageId: `mod:${publisherId}.wandering_fragments`, version: '1.0.0', displayName: '云游人物片段（本地测试）',
    openingPresets: {
      [entryId(4)]: {displayName: '云游剑修', scope: 'partial', values: {protagonist: {name: '陆听澜', race: '人族', identity: '云游剑修'}}},
      [entryId(5)]: {displayName: '道侣·沈知微', scope: 'partial', values: {companion: {name: '沈知微', gender: '女', race: '人族', realm: '金丹初期', personality: '直爽豁达'}}},
    } satisfies Record<string, OpeningPresetContent>,
    openingPresetOrder: [entryId(4), entryId(5)],
  },
];

async function main(): Promise<void> {
  const directory = await identifyOpeningDirectory(buildOpeningDirectory(releases));
  const locator = openingDirectoryLocator(directory);
  const now = Date.now();
  const index = registryIndexWireSchemaV2.parse({
    schemaVersion: 2, openingDirectory: locator, cardManifests: [],
    packages: [...releases].sort((left, right) => left.packageId < right.packageId ? -1 : 1).map((release, index) => ({
      packageId: release.packageId, type: 'mod', availability: 'available',
      publisher: {publisherId, currentDisplayName: '本地目录集成 fixture', currentAvatarUrl: null},
      releases: [{
        version: release.version, availability: 'available', displayName: release.displayName,
        summary: '仅用于本地浏览器集成的测试发布数据，未部署 CDN。', tags: ['story'], publishedAt: new Date(now - 1000).toISOString(),
        dependencies: {}, conflicts: {}, thumbnail: null,
        counts: {dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0, openingPresets: Object.keys(release.openingPresets).length},
        artifact: {sha256: 'a'.repeat(64), byteLength: 256, mediaType: 'application/vnd.daoyuan.dymod+zip'},
        releaseDocument: {pathname: `packages/018f0000-0000-7000-8000-${(index + 1).toString(16).padStart(12, '0')}/releases/1.0.0/release-document.json`, sha256: 'b'.repeat(64), byteLength: 256, mediaType: 'application/json'},
      }],
    })),
  });
  const indexIdentity = await identifyRegistryIndex(index);
  const pair = generateKeyPairSync('ed25519');
  const signer = createEd25519RegistrySnapshotDescriptorSignerV1({trustDomain: 'preview', keyId, privateKey: pair.privateKey});
  const signed = signer.sign({trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: now - 1000, contentBaseUrl, indexIdentity: {sha256: indexIdentity.sha256, byteLength: indexIdentity.byteLength}});
  const objects = new Map([
    [signed.descriptor.indexPath, indexIdentity.bytes],
    [locator.pathname, directory.identity.bytes],
  ]);
  const metrics = {bridgeDocuments: 0, apiRequests: 0, deniedRequests: 0, pointerReads: 0, indexReads: 0, directoryReads: 0, publicObjectRequests: 0};
  const immutableBytes = async (url: string): Promise<Uint8Array> => {
    if (!url.startsWith(contentBaseUrl)) throw new Error('Fixture content-base mismatch');
    const pathname = url.slice(contentBaseUrl.length);
    const bytes = objects.get(pathname);
    if (!bytes) throw new Error('Unknown fixture immutable object');
    if (pathname === signed.descriptor.indexPath) metrics.indexReads += 1;
    else metrics.directoryReads += 1;
    return Uint8Array.from(bytes);
  };
  const loadSnapshot = createMaterializedRegistryReader({
    readCurrentPointer: async () => { metrics.pointerReads += 1; return signed.identity.bytes; },
    fetchImmutableBytes: immutableBytes,
    builtInTrustRoot: {trustDomain: 'preview', contentBaseUrl, keys: [{keyId, rawPublicKey: Buffer.from(pair.publicKey.export({format: 'jwk'}).x!, 'base64url')}]},
  });
  const loadDirectory = createMaterializedOpeningDirectoryReader({loadSnapshot, fetchBytes: immutableBytes});
  const cookie = `daoyuan-opening-fixture=${randomBytes(24).toString('hex')}`;
  const handleDirectory = createWorkshopOpeningDirectoryHttpHandler({
    environment: {DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true'}, loadDirectory,
    readAccess: async request => {
      if (request.headers.get('cookie')?.split(';').some(value => value.trim() === cookie)) return {kind: 'allowed', source: 'access-flag'};
      metrics.deniedRequests += 1;
      return {kind: 'unauthenticated'};
    },
  });
  const bridge = await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    entryPoints: ['src/modules/registry/ui/client/opening-directory-bridge.ts'],
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'OpeningDirectoryFixtureBridge', target: 'es2022', minify: true,
  });
  const javascript = bridge.outputFiles[0]?.contents;
  if (!javascript) throw new Error('Opening bridge compilation did not produce JavaScript');
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>本地开局目录桥</title></head><body><p>本地签名目录 fixture · 非 CDN 部署</p><script src="/__fixture/opening-bridge.js"></script><script>OpeningDirectoryFixtureBridge.installOpeningDirectoryBridge(window);</script></body></html>';
  const send = (response: ServerResponse, status: number, contentType: string, body: string | Uint8Array) => {
    response.writeHead(status, {'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow'});
    response.end(body);
  };
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const url = new URL(incoming.url ?? '/', origin);
      if (incoming.method !== 'GET') { send(outgoing, 405, 'text/plain', 'GET only'); return; }
      if (url.pathname === '/workshop/embed/opening-presets') {
        metrics.bridgeDocuments += 1;
        outgoing.setHeader('Set-Cookie', `${cookie}; Path=/workshop; HttpOnly; SameSite=Lax`);
        outgoing.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors http://127.0.0.1:*; base-uri 'none'");
        send(outgoing, 200, 'text/html; charset=utf-8', html); return;
      }
      if (url.pathname === '/__fixture/opening-bridge.js') { send(outgoing, 200, 'text/javascript; charset=utf-8', javascript); return; }
      if (url.pathname === '/__fixture/metrics') {
        send(outgoing, 200, 'application/json', JSON.stringify({...metrics, fixture: {kind: 'local-signed-publication', sources: directory.wire.data.sources, presets: directory.wire.data.presets.map(preset => ({entryId: preset.entryId, displayName: preset.displayName, scope: preset.scope})), directorySha256: directory.identity.sha256}})); return;
      }
      if (url.pathname === '/workshop/api/registry/opening-directory') {
        metrics.apiRequests += 1;
        const headers = new Headers();
        if (incoming.headers.cookie) headers.set('cookie', incoming.headers.cookie);
        const result = await handleDirectory(new Request(url, {headers}));
        outgoing.writeHead(result.status, Object.fromEntries(result.headers));
        outgoing.end(Buffer.from(await result.arrayBuffer())); return;
      }
      const object = objects.get(url.pathname.slice(1));
      if (object) { metrics.publicObjectRequests += 1; send(outgoing, 200, 'application/json', object); return; }
      send(outgoing, 404, 'text/plain', 'Not found');
    })().catch((error: unknown) => {
      if (!outgoing.headersSent) send(outgoing, 500, 'text/plain', 'Fixture request failed');
      else outgoing.destroy();
      process.stderr.write(`${error instanceof Error ? error.message : 'Fixture request failed'}\n`);
    });
  });
  await new Promise<void>((resolve, reject) => server.listen(port, host, resolve).once('error', reject));
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
  process.stdout.write(`${JSON.stringify({origin, bridge: `${origin}/workshop/embed/opening-presets`, metrics: `${origin}/__fixture/metrics`, kind: 'local-signed-publication', presetCount: directory.wire.data.presets.length})}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main().catch(error => { process.stderr.write(`${error instanceof Error ? error.stack : error}\n`); process.exitCode = 1; });
}
