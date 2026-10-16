/** CLI-only loopback publication fixture. Never imported by application routes. */
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build } from 'esbuild';
import { NextRequest } from 'next/server';
import { z } from 'zod';

import { DAOYUAN_WIKI_LEGAL_VERSION, AUTH_SESSION_CHANNEL_NAME, encodeAuthSessionBroadcast, encodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken, inspectRequestSession, AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK } from '@daoyuan/auth/session/server';
import type { OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import { createWorkshopAccessPolicy, type WorkshopAccessResult } from '@/modules/access/server/policy';
import { createWorkshopAccessProxy } from '@/modules/access/server';
import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@/modules/registry/domain/opening-directory';
import { identifyRegistryIndex, registryIndexWireSchemaV3 } from '@/modules/registry/domain/snapshot-index';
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
  // Default mode preserves the existing signed-directory journey. Auth mode
  // starts without a session and never grants access from a document GET.
  const authMode = process.argv.includes('--auth');
  const directory = await identifyOpeningDirectory(buildOpeningDirectory(releases));
  const locator = openingDirectoryLocator(directory);
  const now = Date.now();
  const index = registryIndexWireSchemaV3.parse({
    schemaVersion: 3, openingDirectory: locator, cardManifests: [],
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
  const metrics = {bridgeDocuments: 0, gateDocuments: 0, apiRequests: 0, deniedRequests: 0, pointerReads: 0, indexReads: 0, directoryReads: 0, publicObjectRequests: 0, sessionReads: 0, authTransitions: 0};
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
  const authEnvironment = {DAOYUAN_ENVIRONMENT: 'development', DAOYUAN_AUTH_SESSION_SECRET: randomBytes(32).toString('base64')};
  const sessionConfig = readAuthSessionRuntimeConfig(authEnvironment);
  const allowedSubject = '123456789012345678';
  // Loopback HTTP needs development cookie attributes, while the policy must
  // execute its released Preview access checks instead of the local bypass.
  const accessEnvironment = {DAOYUAN_ENVIRONMENT: 'preview', VERCEL_ENV: 'preview', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true'};
  const accessPolicy = createWorkshopAccessPolicy({
    readSession: (request, _environment, options) => readVerifiedAuthSession(request, authEnvironment, options),
    accessProvider: {evaluate: async subject => subject === allowedSubject},
  });
  const readAccess = async (request: Request): Promise<WorkshopAccessResult> => {
    const access = authMode ? await accessPolicy(request, accessEnvironment)
      : request.headers.get('cookie')?.split(';').some(value => value.trim() === cookie)
        ? {kind: 'allowed' as const, source: 'access-flag' as const}
        : {kind: 'unauthenticated' as const};
    if (access.kind !== 'allowed') metrics.deniedRequests += 1;
    return access;
  };
  const proxy = createWorkshopAccessProxy({readAccess, environment: accessEnvironment});
  const handleDirectory = createWorkshopOpeningDirectoryHttpHandler({
    environment: {DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true'}, loadDirectory,
    authorize: readAccess,
  });
  const bridge = await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    entryPoints: ['src/modules/registry/ui/client/opening-directory-bridge.ts'],
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'OpeningDirectoryFixtureBridge', target: 'es2022', minify: true,
  });
  const javascript = bridge.outputFiles[0]?.contents;
  if (!javascript) throw new Error('Opening bridge compilation did not produce JavaScript');
  const gate = authMode ? await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    stdin: {resolveDir: fileURLToPath(new URL('../../', import.meta.url)), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {AppRouterContext} from 'next/dist/shared/lib/app-router-context.shared-runtime';
      import {z} from 'zod';
      import {WorkshopEmbedAccessGate} from './src/app/workshop/[locale]/(embed)/embed/access-gate/_components/WorkshopEmbedAccessGate';
      const root = document.getElementById('gate');
      const state = z.enum(['unauthenticated', 'denied', 'unavailable']).parse(root.dataset.state);
      // Only the Next document refresh transport is adapted. The real gate,
      // auth facade, session subscription and bridge run unchanged. As with
      // router.refresh(), unchanged gate state keeps the existing auth provider.
      const router = {refresh: async () => {
        const next = z.enum(['allowed', 'unauthenticated', 'denied', 'unavailable']).parse(
          await (await fetch('/__fixture/auth/access', {cache: 'no-store'})).text());
        if (next !== state) location.reload();
      }};
      createRoot(root).render(<AppRouterContext.Provider value={router}>
        <WorkshopEmbedAccessGate state={state} returnTo="/workshop/embed/opening-presets" />
      </AppRouterContext.Provider>);
    `},
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', minify: true, jsx: 'automatic',
    define: {'process.env.NODE_ENV': '"production"', 'process.env.NEXT_RUNTIME': 'undefined', 'process.env': '{}'},
  }) : null;
  const gateJavascript = gate?.outputFiles[0]?.contents;
  if (authMode && !gateJavascript) throw new Error('Access gate compilation did not produce JavaScript');
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Local opening directory bridge</title></head><body><p>Local signed directory fixture; no CDN deployment</p><script src="/__fixture/opening-bridge.js"></script><script>OpeningDirectoryFixtureBridge.installOpeningDirectoryBridge(window);</script></body></html>';
  const send = (response: ServerResponse, status: number, contentType: string, body: string | Uint8Array) => {
    response.writeHead(status, {'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow'});
    response.end(body);
  };
  const sendResponse = async (outgoing: ServerResponse, response: Response) => {
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  };
  if (process.argv.includes('--check')) {
    process.stdout.write(`Compiled signed-directory fixture${authMode ? ' with production access gate' : ''}; no listener started.\n`);
    return;
  }
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const url = new URL(incoming.url ?? '/', origin);
      const headers = new Headers();
      if (incoming.headers.cookie) headers.set('cookie', incoming.headers.cookie);
      const request = new NextRequest(url, {headers});
      // These fixture-only transitions issue real encrypted sessions using a
      // fresh process-local key. They do not call Discord or a remote flag store.
      if (authMode && incoming.method === 'POST' && url.pathname.startsWith('/__fixture/auth/')) {
        if (incoming.headers.origin !== origin) { send(outgoing, 403, 'text/plain', 'Expected fixture origin'); return; }
        const state = z.enum(['anonymous', 'denied', 'allowed']).safeParse(url.pathname.slice('/__fixture/auth/'.length));
        if (!state.success) { send(outgoing, 400, 'text/plain', 'Unknown fixture authentication state'); return; }
        const token = state.data === 'anonymous' ? '' : (await createDiscordSessionToken({
          id: state.data === 'allowed' ? allowedSubject : '223456789012345678',
          username: 'opening_fixture', displayName: 'Local opening fixture', avatarHash: null,
        }, sessionConfig, DAOYUAN_WIKI_LEGAL_VERSION)).token;
        outgoing.setHeader('Set-Cookie', `${sessionConfig.primaryCookieName}=${token}; Path=/; HttpOnly; SameSite=Lax${token ? '' : '; Max-Age=0'}`);
        metrics.authTransitions += 1;
        send(outgoing, 204, 'text/plain', ''); return;
      }
      if (incoming.method !== 'GET') { send(outgoing, 405, 'text/plain', 'GET only'); return; }
      if (authMode && url.pathname === '/__fixture/auth/access') {
        send(outgoing, 200, 'text/plain', (await readAccess(request)).kind); return;
      }
      if (authMode && url.pathname === '/__fixture/auth/return') {
        const broadcast = JSON.stringify(encodeAuthSessionBroadcast());
        // A same-origin fixture document signals the existing public session
        // channel. No host global, auth facade or fetch implementation is replaced.
        send(outgoing, 200, 'text/html; charset=utf-8', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Local authentication return fixture</title><p>Only the local signed session changes; Discord OAuth is not performed.</p><button>Notify session change</button><script>document.querySelector('button').addEventListener('click', () => {const channel = new BroadcastChannel('${AUTH_SESSION_CHANNEL_NAME}'); channel.postMessage(${broadcast}); channel.close();});</script></html>`); return;
      }
      if (authMode && ['/api/auth/session', '/workshop/api/auth/session'].includes(url.pathname)) {
        metrics.sessionReads += 1;
        // The tooling boundary cannot import an App Router handler. Reuse the
        // auth package's real cookie/JWE reader and public response encoder.
        const inspected = await inspectRequestSession(request, sessionConfig, new Date(), AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK);
        const session = inspected.authenticated ? inspected.requestSession.session : null;
        send(outgoing, 200, 'application/json', JSON.stringify(encodeAuthSessionResponse(session ? {
          authenticated: true,
          profile: {username: session.username, displayName: session.displayName, avatarUrl: null},
          sessionKey: session.sessionKey, expiresAt: new Date(session.expiresAt * 1000).toISOString(),
        } : {authenticated: false, reason: inspected.authenticated ? 'unknown' : inspected.reason}))); return;
      }
      if (url.pathname === '/workshop/embed/opening-presets') {
        metrics.bridgeDocuments += 1;
        if (!authMode) outgoing.setHeader('Set-Cookie', `${cookie}; Path=/workshop; HttpOnly; SameSite=Lax`);
        outgoing.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors http://127.0.0.1:*; base-uri 'none'");
        if (authMode) {
          const decision = await proxy(request);
          for (const [name, value] of decision.headers) if (!name.startsWith('x-middleware-')) outgoing.setHeader(name, value);
          const rewrite = decision.headers.get('x-middleware-rewrite');
          if (rewrite) {
            metrics.gateDocuments += 1;
            const state = z.enum(['unauthenticated', 'denied', 'unavailable']).parse(new URL(rewrite).pathname.split('/').at(-1));
            send(outgoing, 200, 'text/html; charset=utf-8', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Workshop access verification; local fixture</title><div id="gate" data-state="${state}"></div><script src="/__fixture/access-gate.js"></script></html>`); return;
          }
          if (decision.headers.get('x-middleware-next') !== '1') { await sendResponse(outgoing, decision); return; }
        }
        send(outgoing, 200, 'text/html; charset=utf-8', html); return;
      }
      if (url.pathname === '/__fixture/opening-bridge.js') { send(outgoing, 200, 'text/javascript; charset=utf-8', javascript); return; }
      if (authMode && url.pathname === '/__fixture/access-gate.js' && gateJavascript) { send(outgoing, 200, 'text/javascript; charset=utf-8', gateJavascript); return; }
      if (url.pathname === '/__fixture/metrics') {
        send(outgoing, 200, 'application/json', JSON.stringify({...metrics, fixture: {kind: 'local-signed-publication', authMode, sources: directory.wire.data.sources, presets: directory.wire.data.presets.map(preset => ({entryId: preset.entryId, displayName: preset.displayName, scope: preset.scope})), directorySha256: directory.identity.sha256}})); return;
      }
      if (url.pathname === '/workshop/api/registry/opening-directory') {
        metrics.apiRequests += 1;
        if (authMode) {
          const decision = await proxy(request);
          if (decision.headers.get('x-middleware-next') !== '1') { await sendResponse(outgoing, decision); return; }
        }
        await sendResponse(outgoing, await handleDirectory(request)); return;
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
  process.stdout.write(`${JSON.stringify({origin, bridge: `${origin}/workshop/embed/opening-presets`, metrics: `${origin}/__fixture/metrics`, kind: 'local-signed-publication', authMode, presetCount: directory.wire.data.presets.length})}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main().catch(error => { process.stderr.write(`${error instanceof Error ? error.stack : error}\n`); process.exitCode = 1; });
}
