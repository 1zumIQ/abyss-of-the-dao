import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { z } from 'zod';

import { runWorkshopCommand } from '../../deployment/contracts';
import {
  assertCloudflareBrowserBuildArtifact,
  assertCloudflareDeploymentArtifact,
} from '../../deployment/providers/cloudflare';
import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

const HOST = '127.0.0.1';
const PORT = new URL(CLOUDFLARE_PREVIEW_ORIGIN).port;
const BUILD_PUBLIC_SITE_ORIGIN = 'https://workshop-preview-e2e.invalid';
const projectRoot = resolve(import.meta.dirname, '../../..');
const monorepoRoot = resolve(projectRoot, '../..');
const generatedConfigPath = resolve(projectRoot, 'dist/server/wrangler.json');
const localConfigPath = resolve(
  projectRoot,
  'dist/server/.cloudflare-preview-e2e.wrangler.json',
);

const generatedConfigSchema = z.looseObject({
  assets: z.looseObject({
    binding: z.string().optional(),
    directory: z.string(),
    not_found_handling: z.string().optional(),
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
  fixturePath: string,
): Promise<NodeJS.ProcessEnv> {
  const fixture = decodePublicRouteRegistryFixture(
    await readFile(fixturePath, 'utf8'),
  );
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
  return environment;
}

async function writeLocalWranglerConfig(): Promise<void> {
  const generated = generatedConfigSchema.parse(JSON.parse(
    await readFile(generatedConfigPath, 'utf8'),
  ) as unknown);
  const config = {
    name: 'daoyuan-workshop-cloudflare-preview-e2e',
    compatibility_date: generated.compatibility_date,
    compatibility_flags: generated.compatibility_flags,
    main: generated.main,
    no_bundle: true,
    rules: generated.rules,
    assets: generated.assets,
    cache: generated.cache,
    exports: generated.exports,
    durable_objects: generated.durable_objects,
    version_metadata: generated.version_metadata,
    r2_buckets: [{
      binding: 'CACHE_BODIES',
      bucket_name: 'daoyuan-workshop-e2e-response-cache',
    }],
    vars: {
      DAOYUAN_AUTH_ORIGIN: CLOUDFLARE_PREVIEW_ORIGIN,
      DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 0x41).toString('base64'),
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      PUBLIC_SITE_ORIGIN: CLOUDFLARE_PREVIEW_ORIGIN,
    },
  };
  await writeFile(
    localConfigPath,
    `${JSON.stringify(config, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
}

async function runWrangler(environment: NodeJS.ProcessEnv): Promise<void> {
  const child = spawn(
    resolve(projectRoot, 'node_modules/.bin/wrangler'),
    [
      'dev',
      '--config',
      localConfigPath,
      '--local',
      '--host',
      HOST,
      '--port',
      PORT,
    ],
    {
      cwd: projectRoot,
      env: Object.assign({ ...environment }, {
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        WRANGLER_LOG: 'error',
      }),
      stdio: 'inherit',
    },
  );
  let stopping = false;
  const stop = () => {
    stopping = true;
    child.kill('SIGTERM');
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await new Promise<void>((resolvePromise, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (stopping) {
          resolvePromise();
          return;
        }
        reject(new Error(
          `Workshop Cloudflare preview exited unexpectedly `
          + `(code=${code ?? 'none'}, signal=${signal ?? 'none'})`,
        ));
      });
    });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

const fixturePath = requiredFixturePath();
try {
  const environment = await buildFreshCloudflareArtifact(fixturePath);
  await writeLocalWranglerConfig();
  await runWrangler(environment);
} finally {
  await rm(localConfigPath, { force: true });
}
