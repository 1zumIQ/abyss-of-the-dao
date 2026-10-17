import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

import { z } from 'zod';
import { createRscRequestUrl } from 'vinext/internal/server/app-rsc-cache-busting';
import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import {
  convertV4MiniflareOptions,
  Miniflare,
  MiniflareWorkerConfigBaseSchema,
  Response as WorkerResponse,
  type V4ModuleDefinition,
} from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

import { runWorkshopCommand } from '../../deployment/contracts';
import {
  assertCloudflareBrowserBuildArtifact,
  assertCloudflareDeploymentArtifact,
} from '../../deployment/providers/cloudflare';
import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
  PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID,
  PUBLIC_ROUTE_UPDATED_PUBLISHER_NAME,
} from '../../http/public-route-registry-fixture';
import {
  verifyAuthoringDocuments,
  verifyDisabledWorkshopResponse,
  verifySharedEmbedShells,
  verifyWorkshopPublicRouteSemantics,
} from '../../http/verify-public-route-semantics';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_UPDATED_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

const HOST = '127.0.0.1';
const PORT = Number(new URL(CLOUDFLARE_PREVIEW_ORIGIN).port);
const BUILD_PUBLIC_SITE_ORIGIN = 'https://workshop-preview-e2e.invalid';
const projectRoot = resolve(import.meta.dirname, '../../..');
const monorepoRoot = resolve(projectRoot, '../..');
const generatedConfigPath = resolve(projectRoot, 'dist/server/wrangler.json');
const MAINTENANCE_SECRET = Buffer.from('local-cloudflare-isr-maintenance').toString('base64url');

const generatedConfigSchema = z.looseObject({
  assets: z.looseObject({
    binding: z.string().optional(),
    directory: z.string(),
    not_found_handling: z.string().optional(),
  }),
  cache: MiniflareWorkerConfigBaseSchema.shape.cache,
  exports: MiniflareWorkerConfigBaseSchema.shape.exports,
  durable_objects: z.object({
    bindings: z.array(z.looseObject({
      name: z.string(),
      class_name: z.string(),
      script_name: z.string().optional(),
    })),
  }),
  compatibility_date: z.string(),
  compatibility_flags: z.array(z.string()).optional(),
  main: z.string(),
  rules: z.array(z.looseObject({
    globs: z.array(z.string()),
    type: z.string(),
  })),
});

function requiredFixturePath(): string {
  return z.string().min(1).parse(
    process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE],
  );
}

async function buildFreshCloudflareArtifact(
  fixture: ReturnType<typeof decodePublicRouteRegistryFixture>,
): Promise<void> {
  const environment = Object.assign({ ...process.env }, {
    DAOYUAN_AUTH_ORIGIN: BUILD_PUBLIC_SITE_ORIGIN,
    DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'preview',
    DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
      fixture.trustedPublicKeyRegistry,
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN:
      new URL(fixture.contentBaseUrl).origin,
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
    PUBLIC_SITE_ORIGIN: BUILD_PUBLIC_SITE_ORIGIN,
  });
  await runWorkshopCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(projectRoot, 'tooling/deployment/run.ts'), 'build'],
    { cwd: projectRoot, environment },
  );
  await assertCloudflareDeploymentArtifact(projectRoot, 'preview');
  await assertCloudflareBrowserBuildArtifact(projectRoot, environment);
}

async function writeLocalWranglerConfig(
  fixture: ReturnType<typeof decodePublicRouteRegistryFixture>,
): Promise<z.infer<typeof generatedConfigSchema>> {
  const generated = generatedConfigSchema.parse(JSON.parse(
    await readFile(generatedConfigPath, 'utf8'),
  ) as unknown);
  const config = {
    name: 'daoyuan-workshop-cloudflare-preview-e2e',
    compatibility_date: generated.compatibility_date,
    compatibility_flags: generated.compatibility_flags,
    main: resolve(dirname(generatedConfigPath), generated.main),
    no_bundle: true,
    rules: generated.rules,
    assets: {
      ...generated.assets,
      directory: resolve(dirname(generatedConfigPath), generated.assets.directory),
    },
    cache: generated.cache,
    exports: generated.exports,
    durable_objects: {
      bindings: generated.durable_objects.bindings.filter((binding) => !binding.script_name),
    },
    version_metadata: generated.version_metadata,
    r2_buckets: [{
      binding: 'CACHE_BODIES',
      bucket_name: 'daoyuan-workshop-e2e-response-cache',
    }, {
      binding: 'WORKSHOP_PRIVATE_OBJECTS',
      bucket_name: 'daoyuan-workshop-e2e-private',
    }],
    vars: {
      DAOYUAN_AUTH_ORIGIN: CLOUDFLARE_PREVIEW_ORIGIN,
      DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 0x41).toString('base64'),
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: fixture.trustedPublicKeyRegistry,
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: new URL(fixture.contentBaseUrl).origin,
      DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'fixture-access-key-id',
      DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'fixture-secret-access-key',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      CRON_SECRET: MAINTENANCE_SECRET,
      PUBLIC_SITE_ORIGIN: CLOUDFLARE_PREVIEW_ORIGIN,
    },
  };
  await writeFile(
    localConfigPath,
    `${JSON.stringify(config, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  return generated;
}

async function verifyPublicPageCacheLifecycle(runtime: Miniflare): Promise<void> {
  const origin = await runtime.ready;
  const { WORKSHOP_PRIVATE_OBJECTS: privateObjects } = await runtime
    .getBindings<Pick<CloudflareEnv, 'WORKSHOP_PRIVATE_OBJECTS'>>();
  await privateObjects.put(fixture.currentPathname.slice(1), Uint8Array.from(fixture.descriptorBytes).buffer, {
    httpMetadata: { contentType: 'application/json' },
  });
  const requests: Request[] = [];
  for (const pathname of [
    workshopPackagePagePath(PUBLIC_ROUTE_FIXTURE_PACKAGE_ID),
    `/workshop/publishers/${PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID}`,
    workshopExactReleasePagePath(PUBLIC_ROUTE_FIXTURE_PACKAGE_ID, '1.0.0'),
  ]) {
    requests.push(new Request(new URL(pathname, origin), {
      headers: { Accept: 'text/html', 'Accept-Language': 'en', Cookie: 'daoyuan.locale=en' },
    }));
    const headers = new Headers({
      Accept: 'text/x-component',
      'Accept-Language': 'en',
      Cookie: 'daoyuan.locale=en',
      RSC: '1',
      'Next-Router-Prefetch': '1',
      'Next-Router-Segment-Prefetch': '1',
      'Next-Router-State-Tree': encodeURIComponent(JSON.stringify({ pathAndSearch: '/workshop', routeId: 'route:/workshop' })),
      'Next-Url': '/workshop?sort=latest',
      'X-Vinext-Rsc-State-Fingerprint': '401e488468e40ccc',
    });
    requests.push(new Request(new URL(await createRscRequestUrl(pathname, headers), origin), { headers }));
  }
  async function read(request: Request, updated: boolean): Promise<string | null> {
    const response = await fetch(request, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    const body = await response.text();
    const rsc = request.headers.has('RSC');
    const expectedPublisher = updated ? PUBLIC_ROUTE_UPDATED_PUBLISHER_NAME : 'HTTP semantics fixture';
    if (response.status !== 200
      || !response.headers.get('content-type')?.includes(rsc ? 'text/x-component' : 'text/html')
      || response.headers.has('set-cookie')
      || !body.includes(expectedPublisher)
      || body.includes(PUBLIC_ROUTE_UPDATED_PUBLISHER_NAME) !== updated) {
      throw new Error(`Public page cache content failed: ${request.url}, status=${response.status}, type=${response.headers.get('content-type')}, cookie=${response.headers.get('set-cookie')?.split('=')[0]}, updated=${updated}, marker=${body.includes(PUBLIC_ROUTE_UPDATED_PUBLISHER_NAME)}`);
    }
    return response.headers.get('x-vinext-cache');
  }
  async function fill(request: Request, updated: boolean): Promise<void> {
    if (await read(request, updated) !== 'MISS') throw new Error(`Expected a cold public page: ${request.url}`);
    const deadline = Date.now() + 10_000;
    do {
      if (await read(request, updated) === 'HIT') return;
      await new Promise((done) => setTimeout(done, 50));
    } while (Date.now() < deadline);
    throw new Error(`Public page did not enter ISR: ${request.url}`);
  }
  for (const request of requests) await fill(request, false);
  if (!updatedFixture) return;
  await privateObjects.put(updatedFixture.currentPathname.slice(1), Uint8Array.from(updatedFixture.descriptorBytes).buffer, {
    httpMetadata: { contentType: 'application/json' },
  });
  for (const request of requests) {
    if (await read(request, false) !== 'HIT') throw new Error(`Public page was not retained before invalidation: ${request.url}`);
  }
  const refreshed = await fetch(new URL('/workshop/api/internal/maintenance/consumer-cache', origin), {
    headers: { Authorization: `Bearer ${MAINTENANCE_SECRET}` },
    signal: AbortSignal.timeout(10_000),
  });
  await refreshed.text();
  for (const request of requests) await fill(request, true);
  process.stdout.write('Cloudflare ISR verified (HTML, RSC prefetch, Registry update and backing-store invalidation; edge purge requires Cloudflare).\n');
}

// Miniflare uses the generated Wrangler configuration and real production modules.
// Its outbound service supplies signed immutable objects to server fetches as well
// as browser tests, without contacting a remote Registry or adding runtime hooks.
const fixturePath = requiredFixturePath();
const fixture = decodePublicRouteRegistryFixture(await readFile(fixturePath, 'utf8'));
const updatedFixturePath = process.env[CLOUDFLARE_PREVIEW_UPDATED_FIXTURE_PATH_VARIABLE];
const updatedFixture = updatedFixturePath
  ? decodePublicRouteRegistryFixture(await readFile(updatedFixturePath, 'utf8'))
  : undefined;
const localConfigDirectory = await mkdtemp(join(tmpdir(), 'daoyuan-cloudflare-runtime-'));
const localConfigPath = resolve(localConfigDirectory, 'wrangler.json');
let enabled: Miniflare | undefined;
let disabled: Miniflare | undefined;
let indexReads = 0;
const unexpectedRequests: string[] = [];
try {
  await buildFreshCloudflareArtifact(fixture);
  const generated = await writeLocalWranglerConfig(fixture);
  const { workerOptions, externalWorkers, main } = unstable_getMiniflareWorkerOptions(localConfigPath);
  if (!main) throw new Error('Cloudflare production entry is missing');
  const moduleRoot = dirname(main);
  const moduleFiles = await readdir(moduleRoot, { recursive: true });
  const modules = [main, ...moduleFiles.map((file) => resolve(moduleRoot, file))]
    .filter((file, index) => index === 0 || file !== main)
    .flatMap<V4ModuleDefinition>((path) => /\.m?js$/u.test(path)
      ? [{ type: 'ESModule' as const, path }]
      : /\.wasm$/u.test(path) ? [{ type: 'CompiledWasm' as const, path }] : []);
  const productionWorker = {
    ...workerOptions,
    name: 'daoyuan-workshop-cloudflare-preview-e2e',
    modulesRules: undefined,
    modulesRoot: moduleRoot,
    modules,
    outboundService(request: Request) {
      const url = new URL(request.url);
      const snapshot = (updatedFixture ? [fixture, updatedFixture] : [fixture]).find((candidate) => (
        url.href === new URL(candidate.indexPathname, candidate.contentBaseUrl).href
      ));
      if (request.method === 'GET' && snapshot) {
        indexReads += 1;
        return new WorkerResponse(Buffer.from(snapshot.indexBytes), {
          headers: { 'content-type': 'application/json' },
        });
      }
      unexpectedRequests.push(`${request.method} ${url.origin}${url.pathname}`);
      return new WorkerResponse(null, { status: 404 });
    },
  };
  function startRuntime(port: number, zoneEnabled: boolean): Miniflare {
    const options = convertV4MiniflareOptions({
      host: HOST,
      port,
      workers: [{
        ...productionWorker,
        bindings: {
          ...(workerOptions.bindings as Record<string, string>),
          DAOYUAN_WORKSHOP_ZONE_ENABLED: String(zoneEnabled),
        },
      }, ...externalWorkers],
    });
    // The V4 bridge cannot represent per-export Workers Cache configuration.
    Object.assign(options.workers[0]!.config, {
      cache: generated.cache,
      exports: generated.exports,
    });
    return new Miniflare(options);
  }
  disabled = startRuntime(0, false);
  await verifyDisabledWorkshopResponse(await disabled.ready);
  if (unexpectedRequests.length > 0 || indexReads !== 0) {
    throw new Error('Disabled Workshop performed outbound I/O');
  }
  await disabled.dispose();
  disabled = undefined;

  enabled = startRuntime(0, true);
  await verifyPublicPageCacheLifecycle(enabled);
  await enabled.dispose();
  indexReads = 0;
  enabled = startRuntime(PORT, true);
  const origin = await enabled.ready;
  // The shells work before Registry storage is seeded and never fetch its Index.
  await verifySharedEmbedShells(origin, 'x-vinext-cache');
  if (unexpectedRequests.length > 0 || indexReads !== 0) {
    throw new Error('Shared embed shells performed outbound I/O');
  }
  const { WORKSHOP_PRIVATE_OBJECTS: privateObjects } = await enabled
    .getBindings<Pick<CloudflareEnv, 'WORKSHOP_PRIVATE_OBJECTS'>>();
  await privateObjects.put(fixture.currentPathname.slice(1), Uint8Array.from(fixture.descriptorBytes).buffer, {
    httpMetadata: { contentType: 'application/json' },
  });
  await verifyWorkshopPublicRouteSemantics(origin);
  await verifyAuthoringDocuments(origin);
  if (indexReads === 0 || unexpectedRequests.length > 0) {
    throw new Error(`Registry fixture reads failed: index=${indexReads}, unexpected=${unexpectedRequests.join(', ')}`);
  }
  process.stdout.write('Cloudflare public HTTP semantics verified (enabled, disabled, signed Registry, shared cache, documents).\n');
  await new Promise<void>((resolvePromise) => {
    process.once('SIGINT', resolvePromise);
    process.once('SIGTERM', resolvePromise);
  });
} finally {
  try {
    await Promise.all([enabled?.dispose(), disabled?.dispose()]);
  } finally {
    await rm(localConfigDirectory, { force: true, recursive: true });
  }
}
