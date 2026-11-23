import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseCloudflareDeployedVersion, readSentryBuildMetadata, recordSentryRelease, writeSentryBuildMetadata } from '@daoyuan/cli/sentry';
import { parse as parseDotenv } from 'dotenv';
import { parse as parseJsonc } from 'jsonc-parser';
import { describe, expect, it, vi } from 'vitest';

import {
  cloudflareWorkersBuildEnvironment,
  cloudflareDevelopmentEnvironment,
  formatCloudflareDevelopmentVariables,
  WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE,
  WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE,
  parseCloudflareWorkersBuildInput,
  isolatedCloudflareBuildEnvironment,
  resolveCloudflareFlagshipAppId,
  WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE,
} from '../../environment/cloudflare-environment';
import {
  assertCloudflareBrowserBuildArtifact,
  assertCloudflareDeploymentArtifact,
  assertCloudflareDevelopmentArtifact,
  cloudflareBrowserBuildConfigurationSha256,
  cloudflareDirectDeployArguments,
  cloudflareWorkersDeployArguments,
  cloudflareDeploymentProvider,
  cloudflareRuntimeVariableNames,
  materializeCloudflareDeploymentConfig,
  parseCloudflareDeploymentInput,
  publishCloudflareWorkersBuildArtifact,
  runCloudflareDeploymentWithRegistryHook,
} from './cloudflare';
import {
  workshopCloudflareDatabaseCompatibilityTag,
} from '@daoyuan/database/tooling/workshop/deployment-compatibility';
import { writeWorkshopDeploymentManifest, type WorkshopDeploymentContext } from '../contracts';

vi.mock('@daoyuan/cli/sentry', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/cli/sentry')>(),
  readSentryUploadConfiguration: vi.fn(async () => ({ org: 'mayuworld', project: 'daoyuan-workshop-preview', authToken: 'fixture' })),
  uploadSentrySourceMaps: vi.fn(async () => undefined),
  recordSentryRelease: vi.fn(async () => undefined),
}));
vi.mock('../registry-metadata-hook', () => ({
  prepareWorkshopRegistryDeploymentHook: vi.fn(async () => ({ publish: async () => undefined })),
}));

const ACCOUNT_ID = 'a'.repeat(32);
const PRODUCTION_FLAGSHIP_APP_ID = '9ab359df-7abb-4e57-862f-e9fa367f6ce4';

describe('Cloudflare release identity', () => {
  it('uses the latest deployed version from appended Wrangler output', () => {
    const version = '0d83acf4-bdf1-4ade-8d68-c93527df7c4e';
    expect(parseCloudflareDeployedVersion([
      JSON.stringify({ type: 'wrangler-session', version: 1 }),
      JSON.stringify({ type: 'deploy', version: 1, version_id: '843f7182-837e-4416-a12a-7d3b7c0a3c97' }),
      JSON.stringify({ type: 'deploy', version: 1, version_id: version }),
      '',
    ].join('\n'))).toBe(version);
  });

  it.each([
    { type: 'version-upload', version_id: '0d83acf4-bdf1-4ade-8d68-c93527df7c4e' },
    { type: 'deploy', version_id: 'invalid' },
  ])('does not record an upload or invalid version as a deployment', (record) => {
    // Operator-facing message; the parser has no error code.
    expect(() => parseCloudflareDeployedVersion(JSON.stringify(record))).toThrow('does not identify a deployed Worker version');
  });
});

const previewGatewayVars = {
  WIKI_AI_GATEWAY_ID: 'daoyuan-workshop-preview-wiki',
  SCRIPT_REVIEW_AI_GATEWAY_ID: 'daoyuan-workshop-preview-script-review',
} as const;

function browserBuildEnvironment() {
  return {
    DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: {
          'preview-v1': {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: 'A'.repeat(43),
          },
        },
      },
    }),
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://objects.preview.example',
    PUBLIC_SITE_ORIGIN: 'https://preview.example',
  };
}

function deploymentEnvironment(
  target: 'preview' | 'production',
): Record<string, string> {
  const values = Object.fromEntries(
    cloudflareRuntimeVariableNames[target].map((name) => [name, `${name}-value`]),
  );
  return {
    ...values,
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: 'cloudflare-api-token',
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: PRODUCTION_FLAGSHIP_APP_ID,
    DAOYUAN_AUTH_ORIGIN: target === 'production'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://preview.daoyuan.mayuworld.com',
    PUBLIC_SITE_ORIGIN: target === 'production'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://preview.daoyuan.mayuworld.com',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: target === 'production'
      ? 'https://workshop-objects.daoyuan.mayuworld.com'
      : 'https://preview-workshop-objects.daoyuan.mayuworld.com',
    DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: ACCOUNT_ID,
    KV_REST_API_URL: 'https://example.upstash.io',
  };
}

async function writeBrowserBuildFixture(
  projectRoot: string,
  environment: Readonly<Record<string, string>>,
  workerUrl: string,
  options: Readonly<{
    registryTrustLocation?: 'entry' | 'reachable-import' | 'unreachable-chunk';
    workerBaseUrl?: string;
    writeWorkerAsset?: boolean;
  }> = {},
): Promise<void> {
  const staticRoot = join(
    projectRoot,
    'dist/client/workshop-static/_next/static',
  );
  const registryPath = join(staticRoot, 'chunks/registry.js');
  const registryTrustPath = join(staticRoot, 'chunks/registry-trust.js');
  const previewPath = join(staticRoot, 'chunks/preview.js');
  const workerPath = join(staticRoot, 'workers/0a1b2c3d-fixture.js');
  await mkdir(join(projectRoot, 'dist/client/.vite'), { recursive: true });
  await mkdir(join(staticRoot, 'chunks'), { recursive: true });
  await mkdir(join(staticRoot, 'workers'), { recursive: true });
  await writeFile(
    join(projectRoot, 'dist/client/.vite/manifest.json'),
    JSON.stringify({
      registry: {
        file: 'workshop-static/_next/static/chunks/registry.js',
        ...(options.registryTrustLocation === 'reachable-import'
          ? { imports: ['registry-trust'] }
          : {}),
        name: 'WorkshopConsumerRegistryProvider',
      },
      ...(options.registryTrustLocation !== undefined
        && options.registryTrustLocation !== 'entry'
        ? {
            'registry-trust': {
              file: 'workshop-static/_next/static/chunks/registry-trust.js',
              name: 'snapshot-client',
            },
          }
        : {}),
      'src/platform/providers/client/cloudflare/preview-worker.ts': {
        assets: [
          'workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
        ],
        file: 'workshop-static/_next/static/chunks/preview.js',
        name: 'preview-worker',
      },
    }),
  );
  await writeFile(
    registryPath,
    options.registryTrustLocation === undefined
      || options.registryTrustLocation === 'entry'
      ? `${environment.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY}\n`
        + `${environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN}/\n`
      : 'export const registryProvider=true;\n',
  );
  if (
    options.registryTrustLocation !== undefined
    && options.registryTrustLocation !== 'entry'
  ) {
    await writeFile(
      registryTrustPath,
      `${environment.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY}\n`
      + `${environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN}/\n`,
    );
  }
  await writeFile(
    previewPath,
    `const create=()=>new Worker(${
      options.workerBaseUrl === undefined
        ? JSON.stringify(workerUrl)
        : `new URL(${JSON.stringify(workerUrl)},${JSON.stringify(
            options.workerBaseUrl,
          )})`
    },{type:"module"});`,
  );
  if (options.writeWorkerAsset !== false) {
    await writeFile(workerPath, 'self.addEventListener("message",()=>{});');
  }
}

/** The Script Review Sandbox container as the Vite build writes it, rebased to dist/server. */
function sandboxContainer(workerName: string) {
  return {
    name: `${workerName}-script-review-sandbox`,
    class_name: 'WorkshopScriptReviewSandbox',
    scheduling_policy: 'durable_object',
    images: {
      'script-review': {
        dockerfile: '../../containers/script-review/Dockerfile',
        build_context: '../../containers/script-review',
      },
    },
  };
}

async function writeDevelopmentArtifactFixture(
  projectRoot: string,
  remoteImages: boolean,
  options: Readonly<{
    queues?: unknown;
    variables?: Readonly<Record<string, unknown>>;
  }> = {},
): Promise<void> {
  await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({ name: 'daoyuan-workshop-local' }));
  await mkdir(join(projectRoot, 'dist/client'), { recursive: true });
  await mkdir(join(projectRoot, 'dist/server'), { recursive: true });
  await mkdir(join(projectRoot, 'containers/script-review'), { recursive: true });
  await writeFile(join(projectRoot, 'containers/script-review/Dockerfile'), 'FROM scratch\n');
  await writeFile(join(projectRoot, 'dist/server/index.js'), 'export default {};\n');
  await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify({
    name: 'daoyuan-workshop-local',
    keep_vars: true,
    main: 'index.js',
    assets: { directory: '../client' },
    images: { binding: 'IMAGES', remote: remoteImages },
    containers: [sandboxContainer('daoyuan-workshop-local')],
    ...(options.queues === undefined ? {} : { queues: options.queues }),
    vars: {
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      ...options.variables,
    },
  }));
}

const previewWorkerName = 'daoyuan-workshop-preview';

async function writePreviewDeploymentFixture(
  projectRoot: string,
  environment: Readonly<Record<string, string>>,
): Promise<void> {
  const queues = { producers: [], consumers: [] };
  await writeDevelopmentArtifactFixture(projectRoot, true);
  await writeBrowserBuildFixture(projectRoot, environment, '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js');
  await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({
    name: 'daoyuan-workshop-local',
    env: { preview: { name: previewWorkerName, queues }, production: { name: 'daoyuan-workshop', queues } },
  }));
  await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify({
    name: previewWorkerName, keep_vars: true, main: 'index.js',
    assets: { directory: '../client' }, images: { binding: 'IMAGES' }, queues,
    containers: [sandboxContainer(previewWorkerName)], ai: { binding: 'AI' },
    vars: { DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: resolveCloudflareFlagshipAppId('preview', {}) }],
  }));
  await writeWorkshopDeploymentManifest(join(projectRoot, 'dist/workshop-deployment.json'), 'cloudflare', 'preview',
    cloudflareBrowserBuildConfigurationSha256(environment));
}

// Deployment guards throw plain errors whose message is the operator's only signal of
// which check refused the artifact or input (no code field), so these tests pin the
// phrase naming that check, or the variable name the message reports.
describe('Cloudflare Workshop deployment input', () => {
  it('validates cached compilation and records the current commit outside the cached task', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-cached-compilation-'));
    const environment = browserBuildEnvironment();
    try {
      await writePreviewDeploymentFixture(projectRoot, environment);
      for (const output of ['client', 'server']) {
        await writeFile(join(projectRoot, `dist/${output}/index.js`), 'export default {};\n//# sourceMappingURL=index.js.map\n');
        await writeFile(join(projectRoot, `dist/${output}/index.js.map`), JSON.stringify({
          version: 3, sources: ['source.ts'], sourcesContent: ['export default {};'], names: [], mappings: 'AAAA',
        }));
      }
      await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), 'cached-build-id');
      await writeSentryBuildMetadata(projectRoot, 'a'.repeat(40), true);
      await writeFile(join(projectRoot, '.gitignore'), 'dist/\n.sentry-sourcemaps/\ncontainers/\n');
      const git = (args: string[]) => execFileSync('git', args, { cwd: projectRoot, encoding: 'utf8' }).trim();
      git(['init', '--quiet']);
      git(['add', '.gitignore', 'wrangler.jsonc']);
      git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'fixture']);
      const commit = git(['rev-parse', 'HEAD']);
      // A hit restores the existing raw dist; neither preparation command needs to compile.
      const commands: { args: readonly string[]; environment?: NodeJS.ProcessEnv }[] = [];
      const buildContext = {
        projectRoot, monorepoRoot: projectRoot,
        environment: {
          ...environment, ...previewGatewayVars, NODE_ENV: 'production', WORKERS_CI: '1', DAOYUAN_SENTRY_SOURCE_MAPS: 'true',
          DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
          TURBO_API: 'https://cache.test', TURBO_TEAM: 'workshop-preview-test',
          WORKERS_BUILD_CACHE_TOKEN: 'test-token', TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'a'.repeat(64),
        } as NodeJS.ProcessEnv,
        runCommand: async (_command: string, args: readonly string[], options: { environment?: NodeJS.ProcessEnv }) => {
          commands.push({ args, environment: options.environment });
        },
      };
      const compileCommand = () => {
        const compile = commands.filter(({ args }) => args.includes('build:cloudflare:compile'));
        expect(compile).toHaveLength(1);
        for (const { environment: other } of commands.filter((command) => command !== compile[0])) {
          expect(other).not.toHaveProperty('WORKERS_BUILD_CACHE_TOKEN');
          expect(other).not.toHaveProperty('TURBO_REMOTE_CACHE_SIGNATURE_KEY');
        }
        return compile[0]!;
      };
      await cloudflareDeploymentProvider.build(buildContext, 'preview');
      const previewCompile = compileCommand();
      expect(previewCompile.args).toEqual(expect.arrayContaining(['--filter=@daoyuan/workshop', '--cache=local:rw,remote:rw']));
      expect(previewCompile.environment).toMatchObject({
        TURBO_TOKEN: 'test-token',
        WORKERS_BUILD_TOOLCHAIN: `${process.version}/${process.platform}/${process.arch}`,
      });
      expect(await readSentryBuildMetadata(projectRoot)).toEqual({
        browserRelease: 'cached-build-id', browserEnabled: false, commit,
      });
      expect(await readFile(join(projectRoot, '.sentry-sourcemaps/client/index.js.map'), 'utf8')).toContain('debugId');
      await expect(readFile(join(projectRoot, 'dist/client/index.js.map'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(join(projectRoot, 'dist/server/index.js.map'), 'utf8')).toContain('debugId');

      // Production uses remote caching too; the Preview fixture still fails target validation.
      commands.length = 0;
      await expect(cloudflareDeploymentProvider.build({
        ...buildContext,
        environment: {
          ...buildContext.environment,
          DAOYUAN_ENVIRONMENT: 'production',
          DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: PRODUCTION_FLAGSHIP_APP_ID,
        },
      }, 'production')).rejects.toThrow('Flagship binding does not match the selected environment');
      const productionCompile = compileCommand();
      expect(productionCompile.args).toContain('--cache=local:rw,remote:rw');
      expect(productionCompile.environment).toHaveProperty('TURBO_TOKEN', 'test-token');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('attributes deployed producers from the build without recording an unserved upload', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-release-attribution-'));
    const environment = browserBuildEnvironment();
    const commit = 'a'.repeat(40);
    const browserRelease = 'd370be14-67a4-43a4-bc0c-f5e253e4c4ac';
    const workerRelease = 'd51e044f-7f1b-496b-b8a6-1de6ec5fe930';
    vi.mocked(recordSentryRelease).mockClear();
    try {
      await writePreviewDeploymentFixture(projectRoot, environment);
      await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), browserRelease);
      await writeSentryBuildMetadata(projectRoot, commit, true);
      let published = false;
      vi.mocked(recordSentryRelease).mockImplementation(async () => { expect(published).toBe(true); });
      const context: WorkshopDeploymentContext = {
        projectRoot, monorepoRoot: projectRoot, environment: {
          ...environment,
          NODE_ENV: 'test',
          ...previewGatewayVars,
          DAOYUAN_ENVIRONMENT: 'preview',
          DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        },
        runCommand: async (_command, _args, options) => {
          const output = options.environment.WRANGLER_OUTPUT_FILE_PATH;
          if (output) await writeFile(output, JSON.stringify({ type: 'deploy', version_id: workerRelease }));
          published = true;
        },
      };
      await publishCloudflareWorkersBuildArtifact(context, 'preview', 'upload');
      expect(recordSentryRelease).not.toHaveBeenCalled();
      published = false;
      await publishCloudflareWorkersBuildArtifact(context, 'preview', 'deploy');
      expect(vi.mocked(recordSentryRelease).mock.calls.map(([, version, target, metadata]) => ({ version, target, metadata })))
        .toEqual([
          { version: workerRelease, target: 'preview', metadata: { commit } },
          { version: browserRelease, target: 'preview', metadata: { commit, keepExistingCommits: true } },
        ]);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('leaves the Workers Builds output directory to Wrangler so the build owns the deployed version', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-builds-output-'));
    const outputDirectory = join(projectRoot, 'workers-builds-output');
    const environment = browserBuildEnvironment();
    const workerRelease = 'd51e044f-7f1b-496b-b8a6-1de6ec5fe930';
    const outputFile = 'wrangler-output-2026-11-23_06-09-31_205-3d4e5f.json';
    vi.mocked(recordSentryRelease).mockReset();
    try {
      await writePreviewDeploymentFixture(projectRoot, environment);
      await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), 'd370be14-67a4-43a4-bc0c-f5e253e4c4ac');
      await writeSentryBuildMetadata(projectRoot, 'a'.repeat(40), false);
      const outputPaths: (string | undefined)[] = [];
      await publishCloudflareWorkersBuildArtifact({
        projectRoot, monorepoRoot: projectRoot, environment: {
          ...environment,
          NODE_ENV: 'test',
          ...previewGatewayVars,
          DAOYUAN_ENVIRONMENT: 'preview',
          DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
          WRANGLER_OUTPUT_FILE_DIRECTORY: outputDirectory,
        },
        runCommand: async (_command, _args, options) => {
          outputPaths.push(options.environment.WRANGLER_OUTPUT_FILE_PATH);
          // Wrangler names its own file in the inherited directory.
          await mkdir(options.environment.WRANGLER_OUTPUT_FILE_DIRECTORY!, { recursive: true });
          await writeFile(join(options.environment.WRANGLER_OUTPUT_FILE_DIRECTORY!, outputFile), JSON.stringify({ type: 'deploy', version_id: workerRelease }));
        },
      }, 'preview', 'deploy');

      expect(outputPaths).toEqual([undefined]);
      expect(vi.mocked(recordSentryRelease).mock.calls.map(([, version]) => version)).toEqual([workerRelease]);
      // Workers Builds reads the file after the deploy command exits.
      expect(await readdir(outputDirectory)).toEqual([outputFile]);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each([previewWorkerName, 'another-worker'])('only promotes uploads for the selected Preview Worker (%s)', async (uploadedWorker) => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-manual-preview-'));
    const environment = {
      ...previewGatewayVars,
      ...deploymentEnvironment('preview'),
      NODE_ENV: 'test' as const,
      DAOYUAN_ENVIRONMENT: 'preview' as const,
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' as const,
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: browserBuildEnvironment().DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
    };
    const version = 'd51e044f-7f1b-496b-b8a6-1de6ec5fe930';
    const writes: string[][] = [];
    try {
      await writePreviewDeploymentFixture(projectRoot, environment);
      const deployment = cloudflareDeploymentProvider.publish({
        projectRoot, monorepoRoot: projectRoot, environment,
        runCommand: async (_command, args, options) => {
          if (args[0] === 'whoami') return;
          writes.push(args.slice(0, args.indexOf('--config')));
          if (args[0] === 'versions' && args[1] === 'upload') {
            await writeFile(options.environment.WRANGLER_OUTPUT_FILE_PATH!, [
              JSON.stringify({ type: 'wrangler-session', version: 1 }),
              JSON.stringify({ type: 'version-upload', worker_name: uploadedWorker, version_id: version }),
            ].join('\n'));
          }
        },
      }, 'preview', { dryRun: false });

      if (uploadedWorker === previewWorkerName) {
        await deployment;
        expect(writes).toEqual([['versions', 'upload'], ['versions', 'deploy', `${version}@100%`, '--yes'], ['triggers', 'deploy']]);
      } else {
        await expect(deployment).rejects.toThrow('does not identify an uploaded version');
        expect(writes).toEqual([['versions', 'upload']]);
      }
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('preserves Preview Flagship and requires a separate explicit Production application', async () => {
    const previewAppId = resolveCloudflareFlagshipAppId('preview', {});
    const source = parseJsonc(await readFile(new URL('../../../wrangler.jsonc', import.meta.url), 'utf8'));
    expect(source.env.preview.flagship).toEqual([{
      binding: 'WORKSHOP_ACCESS_FLAGS', app_id: previewAppId, remote: true,
    }]);
    expect(source.env.production.flagship).toEqual([]);
    for (const appId of [undefined, previewAppId, 'invalid']) {
      expect(() => parseCloudflareDeploymentInput('production', {
        ...deploymentEnvironment('production'),
        DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: appId,
      })).toThrow(/PRODUCTION_FLAGSHIP_APP_ID/u);
      expect(() => parseCloudflareWorkersBuildInput({
        ...browserBuildEnvironment(),
        DAOYUAN_ENVIRONMENT: 'production',
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: appId,
      })).toThrow(/PRODUCTION_FLAGSHIP_APP_ID/u);
    }
    const input = parseCloudflareDeploymentInput('production', deploymentEnvironment('production'));
    expect(input.flagshipAppId).toBe(PRODUCTION_FLAGSHIP_APP_ID);
    expect(input.runtimeVariables).not.toHaveProperty('DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID');
    const environment = await isolatedCloudflareBuildEnvironment('/nonexistent-workshop', process.env, 'production', input);
    expect(environment.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID).toBe(PRODUCTION_FLAGSHIP_APP_ID);
  });

  /** A Production artifact as the build writes it, valid unless a test changes it. */
  async function writeProductionArtifactFixture(projectRoot: string) {
    await writeDevelopmentArtifactFixture(projectRoot, true);
    const configPath = join(projectRoot, 'dist/server/wrangler.json');
    const config = JSON.parse(await readFile(configPath, 'utf8'));
    config.name = 'daoyuan-workshop';
    config.containers = [sandboxContainer('daoyuan-workshop')];
    config.ai = { binding: 'AI' };
    config.vars.DAOYUAN_ENVIRONMENT = 'production';
    config.queues = { producers: [], consumers: [] };
    config.flagship = [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: PRODUCTION_FLAGSHIP_APP_ID }];
    await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({
      name: 'daoyuan-workshop-local',
      env: { preview: { name: 'daoyuan-workshop-preview', queues: config.queues }, production: { name: 'daoyuan-workshop', queues: config.queues } },
    }));
    await writeFile(configPath, JSON.stringify(config));
    return { configPath, config };
  }

  it('requires each deployed environment\'s own AI binding for Script Review classification', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-classifier-artifact-'));
    try {
      const { configPath, config } = await writeProductionArtifactFixture(projectRoot);
      await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
        .resolves.toMatchObject({ ai: { binding: 'AI' } });

      // The AI binding is not inherited from the local configuration.
      for (const ai of [undefined, { binding: 'WORKSHOP_AI' }]) {
        await writeFile(configPath, JSON.stringify({ ...config, ai }));
        await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
          .rejects.toThrow('lacks its Script Review classifier binding');
      }
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects missing or cross-environment Flagship artifacts before publication', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-flagship-artifact-'));
    try {
      const { configPath, config } = await writeProductionArtifactFixture(projectRoot);
      for (const appId of [undefined, resolveCloudflareFlagshipAppId('preview', {})]) {
        config.flagship = [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: appId }];
        await writeFile(configPath, JSON.stringify(config));
        await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
          .rejects.toThrow(/Flagship binding/u);
      }
      config.flagship = [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: PRODUCTION_FLAGSHIP_APP_ID }];
      await writeFile(configPath, JSON.stringify(config));
      await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
        .resolves.toMatchObject({ flagship: config.flagship });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('publishes Registry drift only after an active deployment succeeds', async () => {
    const events: string[] = [];
    const prepare = vi.fn(async () => {
      events.push('preflight');
      return {
        publish: vi.fn(async () => {
          events.push('registry');
        }),
      };
    });
    const deploy = vi.fn(async () => {
      events.push('deploy');
    });

    await runCloudflareDeploymentWithRegistryHook(true, prepare, deploy, async () => {
      events.push('sentry');
    });

    expect(events).toEqual(['preflight', 'deploy', 'sentry', 'registry']);
    expect(prepare).toHaveBeenCalledOnce();
    expect(deploy).toHaveBeenCalledOnce();
  });

  it('does not publish drift for upload/dry-run or after a failed deployment', async () => {
    const publish = vi.fn(async () => undefined);
    const prepare = vi.fn(async () => ({ publish }));
    const upload = vi.fn(async () => undefined);
    const recordRelease = vi.fn(async () => undefined);

    await runCloudflareDeploymentWithRegistryHook(false, prepare, upload, recordRelease);
    expect(prepare).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledOnce();

    const deploymentFailure = new Error('deployment failed');
    await expect(runCloudflareDeploymentWithRegistryHook(
      true,
      prepare,
      async () => { throw deploymentFailure; },
      recordRelease,
    )).rejects.toBe(deploymentFailure);
    expect(prepare).toHaveBeenCalledOnce();
    expect(publish).not.toHaveBeenCalled();
    expect(recordRelease).not.toHaveBeenCalled();
  });

  it.each(['registry', 'sentry', 'both'])(
    'runs both post-deploy actions and reports failures when %s fails',
    async (failure) => {
      const deploy = vi.fn(async () => undefined);
      const queueFailure = new Error('Registry Queue unavailable');
      const sentryFailure = new Error('Sentry unavailable');
      const publish = vi.fn(async () => {
        if (failure !== 'sentry') throw queueFailure;
      });
      const recordRelease = vi.fn(async () => {
        if (failure !== 'registry') throw sentryFailure;
      });

      const deployment = runCloudflareDeploymentWithRegistryHook(
        true,
        async () => ({ publish }),
        deploy,
        recordRelease,
      );
      if (failure === 'both') {
        await expect(deployment).rejects.toMatchObject({
          name: 'AggregateError', errors: [sentryFailure, queueFailure],
        });
      } else {
        await expect(deployment).rejects.toBe(failure === 'registry' ? queueFailure : sentryFailure);
      }

      expect(deploy).toHaveBeenCalledOnce();
      expect(publish).toHaveBeenCalledOnce();
      expect(recordRelease).toHaveBeenCalledOnce();
    },
  );

  it('requires each environment\'s own Script Review Sandbox container and image sources', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-sandbox-artifact-'));
    try {
      await writeDevelopmentArtifactFixture(projectRoot, true);
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .resolves.toMatchObject({ containers: [sandboxContainer('daoyuan-workshop-local')] });

      const configPath = join(projectRoot, 'dist/server/wrangler.json');
      const config = JSON.parse(await readFile(configPath, 'utf8'));
      // Containers are not inherited, so another environment's application is a missing one.
      for (const containers of [undefined, [sandboxContainer('daoyuan-workshop-preview')]]) {
        await writeFile(configPath, JSON.stringify({ ...config, containers }));
        await expect(assertCloudflareDevelopmentArtifact(projectRoot))
          .rejects.toThrow('lacks its Script Review Sandbox container');
      }
      await writeFile(configPath, JSON.stringify(config));
      await rm(join(projectRoot, 'containers/script-review/Dockerfile'));
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .rejects.toThrow('artifact files are unavailable');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('requires high-fidelity Images for the development artifact', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-development-artifact-'));
    try {
      await writeDevelopmentArtifactFixture(projectRoot, true);
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .resolves.toMatchObject({ images: { binding: 'IMAGES', remote: true } });

      await writeDevelopmentArtifactFixture(projectRoot, false);
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .rejects.toThrow('development configuration is invalid');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects Queue bindings and HTTP credentials in the development artifact', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-development-queue-'));
    try {
      await writeDevelopmentArtifactFixture(projectRoot, true, {
        queues: {
          producers: [{
            binding: 'WORKSHOP_ASSET_EXPIRY_QUEUE',
            queue: 'daoyuan-workshop-preview-asset-expiry',
          }],
        },
      });
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .rejects.toThrow('development configuration is invalid');

      await writeDevelopmentArtifactFixture(projectRoot, true, {
        variables: {
          [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]: ACCOUNT_ID,
        },
      });
      await expect(assertCloudflareDevelopmentArtifact(projectRoot))
        .rejects.toThrow('development configuration is invalid');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('attests the exact browser trust values in reachable client chunks', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-client-artifact-'));
    const environment = browserBuildEnvironment();
    const chunkPath = join(
      projectRoot,
      'dist/client/workshop-static/_next/static/chunks/registry.js',
    );
    try {
      await writeBrowserBuildFixture(
        projectRoot,
        environment,
        '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
      );

      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).resolves.toBeUndefined();
      expect(cloudflareBrowserBuildConfigurationSha256(environment))
        .toMatch(/^[a-f0-9]{64}$/u);

      await writeFile(chunkPath, 'https://objects.preview.cf.example/');
      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).rejects.toThrow('does not match deployment input');

      await writeBrowserBuildFixture(
        projectRoot,
        environment,
        '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
        { registryTrustLocation: 'reachable-import' },
      );
      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).resolves.toBeUndefined();

      await writeBrowserBuildFixture(
        projectRoot,
        environment,
        '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
        { registryTrustLocation: 'unreachable-chunk' },
      );
      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).rejects.toThrow('does not match deployment input');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects an import-meta URL rewritten against a file build root', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-worker-file-root-'));
    const environment = browserBuildEnvironment();
    try {
      await writeBrowserBuildFixture(
        projectRoot,
        environment,
        '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
        { workerBaseUrl: 'file:///ROOT/preview-worker-provider.ts' },
      );
      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).rejects.toThrow(/Preview Worker artifact/u);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each([
    ['file URL', 'file:///private/_next/static/workers/0a1b2c3d-fixture.js', true],
    [
      'blob URL',
      'blob:https://preview.example/_next/static/workers/0a1b2c3d-fixture.js',
      true,
    ],
    [
      'cross-origin URL',
      'https://assets.example/_next/static/workers/0a1b2c3d-fixture.js',
      true,
    ],
    [
      'unhashed same-build path',
      '/workshop-static/_next/static/workers/preview.js',
      true,
    ],
    [
      'missing Worker asset',
      '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js',
      false,
    ],
  ] as const)('rejects a %s in the Preview Worker artifact', async (
    _label,
    workerUrl,
    writeWorkerAsset,
  ) => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-worker-artifact-'));
    const environment = browserBuildEnvironment();
    try {
      await writeBrowserBuildFixture(projectRoot, environment, workerUrl, {
        writeWorkerAsset,
      });
      await expect(assertCloudflareBrowserBuildArtifact(
        projectRoot,
        environment,
      )).rejects.toThrow(/Preview Worker artifact/u);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('isolates the public Workers Builds input from runtime variables', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-builds-env-'));
    const input = parseCloudflareWorkersBuildInput({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: '{"schemaVersion":1}',
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://objects.example',
      PUBLIC_SITE_ORIGIN: 'https://preview.example',
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
      NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
    });
    try {
      const environment = await cloudflareWorkersBuildEnvironment(projectRoot, {
        WIKI_AI_GATEWAY_ID: 'daoyuan-workshop-wiki',
        SCRIPT_REVIEW_AI_GATEWAY_ID: 'daoyuan-workshop-script-review',
        NODE_ENV: 'production',
        DAOYUAN_ENVIRONMENT: 'production',
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        PATH: '/bin',
        DAOYUAN_AUTH_SESSION_SECRET: 'must-not-survive',
        STORAGE_PROD_DATABASE_URL: 'must-not-survive',
        VERCEL_ENV: 'production',
        SENTRY_AUTH_TOKEN: 'must-not-survive',
      }, input);

      expect(environment).toMatchObject(input);
      expect(environment.DAOYUAN_AUTH_SESSION_SECRET).toBe('');
      expect(environment.STORAGE_PROD_DATABASE_URL).toBe('');
      expect(environment.VERCEL_ENV).toBe('');
      expect(environment.SENTRY_AUTH_TOKEN).toBe('');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('preserves dashboard runtime bindings without treating them as conflicts', () => {
    for (const action of ['deploy', 'upload'] as const) {
      const arguments_ = cloudflareWorkersDeployArguments(
        '/workspace/apps/workshop',
        action,
      );
      expect(arguments_).toContain('--keep-vars');
      expect(arguments_).toContain(workshopCloudflareDatabaseCompatibilityTag);
      expect(arguments_).not.toContain('--strict');
      expect(arguments_).not.toContain('--secrets-file');
    }
  });

  it('allows the explicit secret-to-var binding type migration locally', () => {
    const arguments_ = cloudflareDirectDeployArguments(
      '/workspace/apps/workshop',
      '/tmp/workshop/wrangler.json',
      false,
    );

    expect(arguments_).not.toContain('--strict');
    expect(arguments_).toContain(workshopCloudflareDatabaseCompatibilityTag);
    expect(arguments_).not.toContain('--keep-vars');
    expect(arguments_).not.toContain('--secrets-file');
  });

  it('projects only the selected Preview runtime bindings', () => {
    const input = parseCloudflareDeploymentInput(
      'preview',
      deploymentEnvironment('preview'),
    );

    expect(input.accountId).toBe(ACCOUNT_ID);
    expect(input.apiToken).toBe('cloudflare-api-token');
    expect(Object.keys(input.runtimeVariables).sort()).toEqual(
      [...cloudflareRuntimeVariableNames.preview].sort(),
    );
    expect(input.runtimeVariables).not.toHaveProperty('CLOUDFLARE_API_TOKEN');
    expect(input.runtimeVariables).not.toHaveProperty('CRON_SECRET');
    expect(input.runtimeVariables).not.toHaveProperty(
      'STORAGE_PROD_DATABASE_URL',
    );
    expect(input.runtimeVariables).not.toHaveProperty(
      'STORAGE_PREVIEW_DATABASE_URL',
    );
  });

  it('projects the operator route variables only when the target provides them', () => {
    const operator = {
      DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ',
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: '01890d57-02d8-7cc1-98a1-123456789abc',
    };

    expect(parseCloudflareDeploymentInput('preview', {
      ...deploymentEnvironment('preview'),
      ...operator,
    }).runtimeVariables).toMatchObject(operator);
    const disabled = parseCloudflareDeploymentInput('preview', deploymentEnvironment('preview'));
    expect(disabled.runtimeVariables).not.toHaveProperty('DAOYUAN_WORKSHOP_OPERATOR_TOKEN');
    expect(disabled.runtimeVariables).not.toHaveProperty('DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID');
  });

  it('separates optional server telemetry from public browser build values', () => {
    const input = parseCloudflareDeploymentInput('preview', {
      ...deploymentEnvironment('preview'),
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
      NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://browser@example.ingest.sentry.io/2',
    });
    const config = materializeCloudflareDeploymentConfig(
      '/workspace/apps/workshop',
      {
        name: 'daoyuan-workshop-preview',
        keep_vars: true,
        main: 'index.js',
        assets: { directory: '../client' },
        images: { binding: 'IMAGES' },
        vars: {},
      },
      input,
    );

    expect(input.runtimeVariables).toMatchObject({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
    });
    expect(input.browserBuildVariables).toEqual({
      NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://browser@example.ingest.sentry.io/2',
    });
    expect(config.vars).not.toHaveProperty(
      'NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED',
    );
    expect(config.vars).not.toHaveProperty('NEXT_PUBLIC_SENTRY_DSN');
  });

  it('materializes every selected runtime value as a plaintext Worker var', () => {
    const input = parseCloudflareDeploymentInput(
      'production',
      deploymentEnvironment('production'),
    );
    const config = materializeCloudflareDeploymentConfig(
      '/workspace/apps/workshop',
      {
        name: 'daoyuan-workshop',
        keep_vars: true,
        main: 'index.js',
        assets: { directory: '../client' },
        images: { binding: 'IMAGES' },
        vars: {
          DAOYUAN_ENVIRONMENT: 'production',
          DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        },
      },
      input,
    );

    expect(config).not.toHaveProperty('secrets');
    expect(config).toHaveProperty('account_id', ACCOUNT_ID);
    expect(config.vars).toMatchObject(input.runtimeVariables);
    expect(config.main).toBe('/workspace/apps/workshop/dist/server/index.js');
    expect(config.assets).toMatchObject({
      directory: '/workspace/apps/workshop/dist/client',
    });
  });

  it('materializes container image sources at absolute paths', () => {
    const config = materializeCloudflareDeploymentConfig(
      '/workspace/apps/workshop',
      {
        name: 'daoyuan-workshop',
        keep_vars: true,
        main: 'index.js',
        assets: { directory: '../client' },
        images: { binding: 'IMAGES' },
        containers: [sandboxContainer('daoyuan-workshop')],
        vars: {},
      },
      parseCloudflareDeploymentInput('production', deploymentEnvironment('production')),
    );

    expect(config.containers).toEqual([{
      ...sandboxContainer('daoyuan-workshop'),
      images: {
        'script-review': {
          dockerfile: '/workspace/apps/workshop/containers/script-review/Dockerfile',
          build_context: '/workspace/apps/workshop/containers/script-review',
        },
      },
    }]);
  });

  it('leaves a published container image as its pinned reference', () => {
    const image = `registry.cloudflare.com/${ACCOUNT_ID}/daoyuan-workshop-script-review@sha256:${'a'.repeat(64)}`;
    const container = { ...sandboxContainer('daoyuan-workshop'), images: { 'script-review': { image } } };
    const config = materializeCloudflareDeploymentConfig(
      '/workspace/apps/workshop',
      {
        name: 'daoyuan-workshop',
        keep_vars: true,
        main: 'index.js',
        assets: { directory: '../client' },
        images: { binding: 'IMAGES' },
        containers: [container],
        vars: {},
      },
      parseCloudflareDeploymentInput('production', deploymentEnvironment('production')),
    );

    expect(config.containers).toEqual([container]);
  });

  it('rejects cross-account R2 credentials and mismatched runtime identity', () => {
    expect(() => parseCloudflareDeploymentInput('production', {
      ...deploymentEnvironment('production'),
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'b'.repeat(32),
    })).toThrow(
      /DAOYUAN_ENVIRONMENT[\s\S]*DAOYUAN_WORKSHOP_R2_ACCOUNT_ID/u,
    );
  });

  it('runs development with the isolated Preview trust and secret set', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-cloudflare-env-'));
    const preview = deploymentEnvironment('preview');
    preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY = JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: [{ keyId: 'preview-v1', algorithm: 'Ed25519' }],
      },
    });
    try {
      await writeFile(
        join(projectRoot, '.env.cloudflare.preview'),
        Object.entries({
          ...preview,
          STORAGE_PREVIEW_DATABASE_URL:
            'postgresql://user:password@example-pooler.neon.tech/database?sslmode=require',
        }).map(([name, value]) => (
          `${name}="${value}"`
        )).join('\n'),
        'utf8',
      );
      await writeFile(
        join(projectRoot, '.env.cloudflare.development'),
        [
          'DAOYUAN_AUTH_ORIGIN="http://127.0.0.1:3000"',
          'PUBLIC_SITE_ORIGIN="http://127.0.0.1:3000"',
        ].join('\n'),
        'utf8',
      );
      await writeFile(
        join(projectRoot, '.env.local'),
        'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY="contaminated"\nCRON_SECRET="production-only"\n',
        'utf8',
      );

      const environment = await cloudflareDevelopmentEnvironment(projectRoot, {
        ...process.env,
        DAOYUAN_DEV_PORT_OFFSET: '',
        DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: 'inherited',
        DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI: 'true',
        DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS: 'false',
        VERCEL_ENV: 'production',
      });

      expect(environment).toMatchObject({
        DAOYUAN_ENVIRONMENT: 'development',
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
          preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
        DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
        PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
        CLOUDFLARE_ACCOUNT_ID: preview.CLOUDFLARE_ACCOUNT_ID,
        CLOUDFLARE_ENV: '',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      });
      expect(environment.CRON_SECRET).toBe('');
      expect(environment.VERCEL_ENV).toBe('');
      // Only the Script Review opt-ins that are on reach the Vite config.
      expect(environment.DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI).toBe('true');
      expect(environment.DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS).toBe('');
      expect(environment[WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE]).toBe(
        'postgresql://user:password@example-pooler.neon.tech/database?sslmode=require',
      );
      const devVars = formatCloudflareDevelopmentVariables(environment);
      expect(devVars).toContain(
        `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN='${
          preview.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN
        }'`,
      );
      expect(devVars).not.toContain('CLOUDFLARE_API_TOKEN');
      expect(devVars).not.toContain('CLOUDFLARE_ACCOUNT_ID');
      expect(devVars).not.toContain(WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE);
      expect(devVars).not.toContain('CRON_SECRET');
      expect(parseDotenv(devVars)).toMatchObject({
        DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
        PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
        [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]:
          preview.CLOUDFLARE_ACCOUNT_ID,
        [WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE]:
          preview.CLOUDFLARE_API_TOKEN,
      });
      expect(parseDotenv(devVars).DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY)
        .toBe(preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY);

      await writeFile(
        join(projectRoot, '.env.cloudflare.development'),
        [
          'DAOYUAN_AUTH_ORIGIN="http://127.0.0.1:3000"',
          'PUBLIC_SITE_ORIGIN="http://127.0.0.1:3000"',
          'CRON_SECRET="must-not-override-preview"',
        ].join('\n'),
        'utf8',
      );
      await expect(cloudflareDevelopmentEnvironment(projectRoot, process.env)).rejects.toMatchObject({
        name: 'ZodError', issues: [expect.objectContaining({ code: 'unrecognized_keys', keys: ['CRON_SECRET'] })],
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
