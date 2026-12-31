import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

import { runCommand } from '@daoyuan/cli/command';
import { developmentPort } from '@daoyuan/config/development-ports';
import * as z from 'zod';
import {
  convertV4MiniflareOptions,
  Miniflare,
  MiniflareWorkerConfigBaseSchema,
  Response as WorkerResponse,
  type V4ModuleDefinition,
} from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

import {
  assertCloudflareBrowserBuildArtifact,
  assertCloudflareDeploymentArtifact,
} from '../../../deployment/providers/cloudflare';
import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import { createSignedPublicRouteRegistryFixture, publicRouteFixtureDocuments } from '../../http/public-route-registry-fixture';
import {
  verifyAuthoringDocuments,
  verifyDisabledWorkshopResponse,
  verifySharedEmbedShells,
  verifySharedPublicPages,
  verifySharedRegistryReads,
  verifyWorkshopPublicRouteSemantics,
} from '../../http/verify-public-route-semantics';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

const HOST = '127.0.0.1';
// Wiki's proxy and cross-zone tests use the local Workshop port. Give them
// the same isolated Worker as the browser fixture, without a Preview account.
const forWiki = process.argv.includes('--wiki');
const previewOrigin = forWiki ? `http://${HOST}:${developmentPort('workshop', process.env)}` : CLOUDFLARE_PREVIEW_ORIGIN;
const PORT = Number(new URL(previewOrigin).port);
const BUILD_PUBLIC_SITE_ORIGIN = 'https://workshop-preview-e2e.invalid';
const projectRoot = resolve(import.meta.dirname, '../../../..');
const monorepoRoot = resolve(projectRoot, '../..');
const generatedConfigPath = resolve(projectRoot, 'dist/server/wrangler.json');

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
  ratelimits: z.array(z.object({
    name: z.string(),
    namespace_id: z.string(),
    simple: z.object({ limit: z.number(), period: z.union([z.literal(10), z.literal(60)]) }),
  })),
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
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(projectRoot, 'tooling/build/run-deployment.ts'), 'build'],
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
    ratelimits: generated.ratelimits,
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
      DAOYUAN_AUTH_ORIGIN: previewOrigin,
      DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 0x41).toString('base64'),
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: fixture.trustedPublicKeyRegistry,
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: new URL(fixture.contentBaseUrl).origin,
      DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'fixture-access-key-id',
      DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'fixture-secret-access-key',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      PUBLIC_SITE_ORIGIN: previewOrigin,
    },
  };
  await writeFile(
    localConfigPath,
    `${JSON.stringify(config, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  return generated;
}

// Miniflare uses the generated Wrangler configuration and real production modules.
// Its outbound service supplies signed immutable objects to server fetches as well
// as browser tests, without contacting a remote Registry or adding runtime hooks.
const fixture = forWiki
  ? await createSignedPublicRouteRegistryFixture({ directoryPackageCount: 13 })
  : decodePublicRouteRegistryFixture(await readFile(requiredFixturePath(), 'utf8'));
const documents = await publicRouteFixtureDocuments(fixture);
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
      if (request.method === 'GET'
        && url.href === new URL(fixture.indexPathname, fixture.contentBaseUrl).href) {
        indexReads += 1;
        return new WorkerResponse(Buffer.from(fixture.indexBytes), {
          headers: { 'content-type': 'application/json' },
        });
      }
      const document = documents.get(url.href);
      if (request.method === 'GET' && document) {
        return new WorkerResponse(Buffer.from(document), { headers: { 'content-type': 'application/json' } });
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

  enabled = startRuntime(PORT, true);
  const origin = await enabled.ready;
  // The shells work before Registry storage is seeded and never fetch its Index.
  await verifySharedEmbedShells(origin, 'x-vinext-cache');
  if (unexpectedRequests.length > 0 || indexReads !== 0) {
    throw new Error('Shared embed shells performed outbound I/O');
  }
  const privateObjects = await enabled.getR2Bucket('WORKSHOP_PRIVATE_OBJECTS') as unknown as R2Bucket;
  await privateObjects.put(fixture.currentPathname.slice(1), Uint8Array.from(fixture.descriptorBytes).buffer, {
    httpMetadata: { contentType: 'application/json' },
  });
  await verifyWorkshopPublicRouteSemantics(origin);
  await verifySharedPublicPages(origin, 'x-vinext-cache');
  await verifySharedRegistryReads(origin, 'x-vinext-cache');
  await verifyAuthoringDocuments(origin);
  if (indexReads === 0 || unexpectedRequests.length > 0) {
    throw new Error(`Registry fixture reads failed: index=${indexReads}, unexpected=${unexpectedRequests.join(', ')}`);
  }
  if (forWiki) {
    // The browser fetches the signed index separately from Miniflare. Share
    // only those public bytes for the lifetime of this isolated server.
    const indexPath = join(localConfigDirectory, 'index.json');
    await writeFile(indexPath, fixture.indexBytes);
    process.stdout.write(`Wiki registry index ${new URL(fixture.indexPathname, fixture.contentBaseUrl)} ${indexPath}\n`);
  }
  process.stdout.write('Cloudflare public HTTP semantics verified (enabled, disabled, signed Registry, shared cache, public page ISR, documents).\n');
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
