import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readSentryBuildMetadata, recordSentryRelease, writeSentryBuildMetadata } from '@daoyuan/cli/sentry';
import { parseCloudflareDeployedVersion } from '@daoyuan/workers-builds/wrangler-output';
import { formatLocalEnvironmentFile } from '@daoyuan/config/local-environment';
import { parse as parseDotenv } from 'dotenv';
import { parse as parseJsonc } from 'jsonc-parser';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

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

beforeEach(() => {
  vi.mocked(recordSentryRelease).mockReset();
});

const ACCOUNT_ID = 'a'.repeat(32);
const PRODUCTION_FLAGSHIP_APP_ID = '9ab359df-7abb-4e57-862f-e9fa367f6ce4';
const PROJECT_ROOT = '/workspace/apps/workshop';
const WORKER_RELEASE = 'd51e044f-7f1b-496b-b8a6-1de6ec5fe930';
const BROWSER_RELEASE = 'd370be14-67a4-43a4-bc0c-f5e253e4c4ac';
const WORKER_URL = '/workshop-static/_next/static/workers/0a1b2c3d-fixture.js';
const RESOLVER_WORKER_URL = '/workshop-static/_next/static/workers/4e5f6a7b-resolver.js';
// The nested resolver construction as Vite emits it inside the Preview Worker.
const RESOLVER_WORKER_REFERENCE = `new Worker(new URL(\n/* @vite-ignore */\n\`${RESOLVER_WORKER_URL}\`,\`\`+import.meta.url),{type:\`module\`})`;
const previewWorkerName = 'daoyuan-workshop-preview';

/** A temporary project root removed when the test finishes. */
async function temporaryProject(): Promise<string> {
  const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-cloudflare-'));
  onTestFinished(() => rm(projectRoot, { recursive: true, force: true }));
  return projectRoot;
}

describe('Cloudflare release identity', () => {
  it('uses the latest deployed version from appended Wrangler output', () => {
    expect(parseCloudflareDeployedVersion([
      JSON.stringify({ type: 'wrangler-session', version: 1 }),
      JSON.stringify({ type: 'deploy', version: 1, version_id: '843f7182-837e-4416-a12a-7d3b7c0a3c97' }),
      JSON.stringify({ type: 'deploy', version: 1, version_id: WORKER_RELEASE }),
      '',
    ].join('\n'))).toBe(WORKER_RELEASE);
  });

  it.each([
    { type: 'version-upload', version_id: WORKER_RELEASE },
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

/** A Workers Builds environment selecting Preview with a valid browser build. */
function previewBuildsEnvironment(extra: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  return {
    ...browserBuildEnvironment(),
    NODE_ENV: 'test',
    ...previewGatewayVars,
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    ...extra,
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
      : 'https://preview.example.com',
    PUBLIC_SITE_ORIGIN: target === 'production'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://preview.example.com',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: target === 'production'
      ? 'https://workshop-objects.daoyuan.mayuworld.com'
      : 'https://workshop-objects.preview.example.com',
    DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: ACCOUNT_ID,
    KV_REST_API_URL: 'https://example.upstash.io',
  };
}

type BrowserBuildOptions = Readonly<{
  registryTrustLocation?: 'entry' | 'reachable-import' | 'unreachable-chunk';
  workerBaseExpression?: string;
  writeWorkerAsset?: boolean;
  /** The Preview Worker's own constructor call for the nested resolver. */
  resolverWorkerReference?: string;
  writeResolverWorkerAsset?: boolean;
}>;

async function writeBrowserBuildFixture(
  projectRoot: string,
  environment: Readonly<Record<string, string>>,
  workerUrl: string,
  options: BrowserBuildOptions = {},
): Promise<void> {
  const staticRoot = join(
    projectRoot,
    'dist/client/workshop-static/_next/static',
  );
  const trustInEntry = options.registryTrustLocation === undefined
    || options.registryTrustLocation === 'entry';
  const trustChunk = `${environment.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY}\n`
    + `${environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN}/\n`;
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
      ...(trustInEntry ? {} : {
        'registry-trust': {
          file: 'workshop-static/_next/static/chunks/registry-trust.js',
          name: 'snapshot-client',
        },
      }),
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
    join(staticRoot, 'chunks/registry.js'),
    trustInEntry ? trustChunk : 'export const registryProvider=true;\n',
  );
  if (!trustInEntry) {
    await writeFile(join(staticRoot, 'chunks/registry-trust.js'), trustChunk);
  }
  await writeFile(
    join(staticRoot, 'chunks/preview.js'),
    `const create=()=>new Worker(${
      options.workerBaseExpression === undefined
        ? JSON.stringify(workerUrl)
        : `new URL(${JSON.stringify(workerUrl)},${options.workerBaseExpression})`
    },{type:"module"});`,
  );
  if (options.writeWorkerAsset !== false) {
    await writeFile(
      join(staticRoot, 'workers/0a1b2c3d-fixture.js'),
      `const resolver=()=>${options.resolverWorkerReference ?? RESOLVER_WORKER_REFERENCE};self.addEventListener("message",()=>{});`,
    );
  }
  if (options.writeResolverWorkerAsset !== false) {
    await writeFile(join(staticRoot, 'workers/4e5f6a7b-resolver.js'), 'self.addEventListener("message",()=>{});');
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

type DevelopmentArtifactOptions = Readonly<{
  remoteImages?: boolean;
  containers?: unknown;
  queues?: unknown;
  variables?: Readonly<Record<string, unknown>>;
}>;

async function writeDevelopmentArtifactFixture(
  projectRoot: string,
  options: DevelopmentArtifactOptions = {},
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
    images: { binding: 'IMAGES', remote: options.remoteImages ?? true },
    worker_loaders: [{ binding: 'WORKSHOP_AGENT_LOADER' }],
    containers: 'containers' in options ? options.containers : [sandboxContainer('daoyuan-workshop-local')],
    ...(options.queues === undefined ? {} : { queues: options.queues }),
    vars: {
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      ...options.variables,
    },
  }));
}

async function writePreviewDeploymentFixture(
  projectRoot: string,
  environment: Readonly<Record<string, string>>,
): Promise<void> {
  const queues = { producers: [], consumers: [] };
  await writeDevelopmentArtifactFixture(projectRoot);
  await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL);
  await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({
    name: 'daoyuan-workshop-local',
    env: { preview: { name: previewWorkerName, queues }, production: { name: 'daoyuan-workshop', queues } },
  }));
  await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify({
    name: previewWorkerName, keep_vars: true, main: 'index.js',
    assets: { directory: '../client' }, images: { binding: 'IMAGES' }, queues,
    worker_loaders: [{ binding: 'WORKSHOP_AGENT_LOADER' }],
    containers: [sandboxContainer(previewWorkerName)], ai: { binding: 'AI' },
    vars: { DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: resolveCloudflareFlagshipAppId('preview', {}) }],
  }));
  await writeWorkshopDeploymentManifest(join(projectRoot, 'dist/workshop-deployment.json'), 'cloudflare', 'preview',
    cloudflareBrowserBuildConfigurationSha256(environment));
}

/** A Production artifact as the build writes it, valid unless a test patches it. */
async function writeProductionArtifactFixture(
  projectRoot: string,
  patch: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  await writeDevelopmentArtifactFixture(projectRoot);
  const queues = { producers: [], consumers: [] };
  await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({
    name: 'daoyuan-workshop-local',
    env: { preview: { name: previewWorkerName, queues }, production: { name: 'daoyuan-workshop', queues } },
  }));
  await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify({
    name: 'daoyuan-workshop',
    keep_vars: true,
    main: 'index.js',
    assets: { directory: '../client' },
    images: { binding: 'IMAGES', remote: true },
    worker_loaders: [{ binding: 'WORKSHOP_AGENT_LOADER' }],
    containers: [sandboxContainer('daoyuan-workshop')],
    ai: { binding: 'AI' },
    queues,
    flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: PRODUCTION_FLAGSHIP_APP_ID }],
    vars: { DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    ...patch,
  }));
}

/** The generated Wrangler config fields materialization reads. */
function generatedConfig(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    name: 'daoyuan-workshop',
    keep_vars: true as const,
    main: 'index.js',
    assets: { directory: '../client' },
    images: { binding: 'IMAGES' as const },
    vars: {},
    ...overrides,
  };
}

// Deployment guards throw plain errors whose message is the operator's only signal of
// which check refused the artifact or input (no code field), so these tests pin the
// phrase naming that check, or the variable name the message reports.

describe('Cloudflare Workshop cached compilation', () => {
  /** A cache hit restores the existing raw dist; neither preparation command compiles. */
  async function cachedCompilation() {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writePreviewDeploymentFixture(projectRoot, environment);
    await mkdir(join(projectRoot, 'tooling/build'), { recursive: true });
    await writeFile(join(projectRoot, 'tooling/build/registry-gate.ts'), 'console.log("candidate registry proof");');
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
    git(['add', '.gitignore', 'wrangler.jsonc', 'tooling/build/registry-gate.ts']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'fixture']);
    const commands: { args: readonly string[]; environment?: NodeJS.ProcessEnv }[] = [];
    const context = {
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
    /** The single compile command; no other command sees the cache credentials. */
    const compileCommand = () => {
      const compile = commands.filter(({ args }) => args.includes('build:cloudflare:compile'));
      expect(compile).toHaveLength(1);
      for (const { environment: other } of commands.filter((command) => command !== compile[0])) {
        expect(other).not.toHaveProperty('WORKERS_BUILD_CACHE_TOKEN');
        expect(other).not.toHaveProperty('TURBO_REMOTE_CACHE_SIGNATURE_KEY');
      }
      return compile[0]!;
    };
    return { projectRoot, context, compileCommand, commit: git(['rev-parse', 'HEAD']) };
  }

  it('remote-caches only the Preview compile command', async () => {
    const { context, compileCommand } = await cachedCompilation();
    await cloudflareDeploymentProvider.build(context, 'preview');

    expect(await readFile(join(context.projectRoot, 'dist/registry-gate.mjs'), 'utf8')).toContain('candidate registry proof');
    const compile = compileCommand();
    expect(compile.args).toEqual(expect.arrayContaining(['--filter=@daoyuan/workshop', '--cache=local:rw,remote:rw']));
    expect(compile.environment).toMatchObject({
      TURBO_TOKEN: 'test-token',
      WORKERS_BUILD_TOOLCHAIN: `${process.version}/${process.platform}/${process.arch}`,
    });
  });

  it('records the current commit and source maps outside the cached task', async () => {
    const { projectRoot, context, commit } = await cachedCompilation();
    await cloudflareDeploymentProvider.build(context, 'preview');

    expect(await readSentryBuildMetadata(projectRoot)).toEqual({
      browserRelease: 'cached-build-id', browserEnabled: false, commit,
    });
    expect(await readFile(join(projectRoot, '.sentry-sourcemaps/client/index.js.map'), 'utf8')).toContain('debugId');
    await expect(readFile(join(projectRoot, 'dist/client/index.js.map'))).rejects.toMatchObject({ code: 'ENOENT' });
    const sentryMap = JSON.parse(await readFile(join(projectRoot, '.sentry-sourcemaps/server/index.js.map'), 'utf8'));
    const workerMap = JSON.parse(await readFile(join(projectRoot, 'dist/server/index.js.map'), 'utf8'));
    const { sourcesContent, ...mapping } = sentryMap;
    expect(sourcesContent).toEqual(['export default {};']);
    expect(mapping.debugId).toBeTruthy();
    expect(workerMap).toEqual(mapping);
  });

  it('remote-caches the Production compile before target validation refuses a Preview artifact', async () => {
    const { context, compileCommand } = await cachedCompilation();
    await expect(cloudflareDeploymentProvider.build({
      ...context,
      environment: {
        ...context.environment,
        DAOYUAN_ENVIRONMENT: 'production',
        DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: PRODUCTION_FLAGSHIP_APP_ID,
      },
    }, 'production')).rejects.toThrow('Flagship binding does not match the selected environment');

    const compile = compileCommand();
    expect(compile.args).toContain('--cache=local:rw,remote:rw');
    expect(compile.environment).toHaveProperty('TURBO_TOKEN', 'test-token');
  });
});

describe('Cloudflare Workers Builds publication', () => {
  async function releaseAttribution() {
    const projectRoot = await temporaryProject();
    const commit = 'a'.repeat(40);
    await writePreviewDeploymentFixture(projectRoot, browserBuildEnvironment());
    await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), BROWSER_RELEASE);
    await writeSentryBuildMetadata(projectRoot, commit, true);
    const state = { published: false };
    vi.mocked(recordSentryRelease).mockImplementation(async () => { expect(state.published).toBe(true); });
    const context: WorkshopDeploymentContext = {
      projectRoot, monorepoRoot: projectRoot, environment: previewBuildsEnvironment(),
      runCommand: async (command, _args, options) => {
        if (command === process.execPath) return;
        const output = options.environment.WRANGLER_OUTPUT_FILE_PATH;
        if (output) await writeFile(output, JSON.stringify({ type: 'deploy', version_id: WORKER_RELEASE }));
        state.published = true;
      },
    };
    return { context, commit };
  }

  it('leaves traffic and release tracking unchanged when Registry verification fails', async () => {
    const { context } = await releaseAttribution();
    const runCommand = vi.fn<WorkshopDeploymentContext['runCommand']>().mockRejectedValue(new Error('incompatible'));
    await expect(publishCloudflareWorkersBuildArtifact({ ...context, runCommand }, 'preview', 'deploy'))
      .rejects.toThrow('incompatible');
    expect(runCommand).toHaveBeenCalledExactlyOnceWith(process.execPath, ['dist/registry-gate.mjs', 'preview'], expect.anything());
    expect(recordSentryRelease).not.toHaveBeenCalled();
  });

  it('does not record a release for an unserved upload', async () => {
    const { context } = await releaseAttribution();
    await publishCloudflareWorkersBuildArtifact(context, 'preview', 'upload');
    expect(recordSentryRelease).not.toHaveBeenCalled();
  });

  it('attributes the deployed Worker and browser releases to the build commit after deploying', async () => {
    const { context, commit } = await releaseAttribution();
    await publishCloudflareWorkersBuildArtifact(context, 'preview', 'deploy');
    expect(vi.mocked(recordSentryRelease).mock.calls.map(([, version, target, metadata]) => ({ version, target, metadata })))
      .toEqual([
        { version: WORKER_RELEASE, target: 'preview', metadata: { commit } },
        { version: BROWSER_RELEASE, target: 'preview', metadata: { commit, keepExistingCommits: true } },
      ]);
  });

  it('leaves the Workers Builds output directory to Wrangler so the build owns the deployed version', async () => {
    const projectRoot = await temporaryProject();
    const outputDirectory = join(projectRoot, 'workers-builds-output');
    const outputFile = 'wrangler-output-2026-11-23_06-09-31_205-3d4e5f.json';
    await writePreviewDeploymentFixture(projectRoot, browserBuildEnvironment());
    await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), BROWSER_RELEASE);
    await writeSentryBuildMetadata(projectRoot, 'a'.repeat(40), false);
    const outputPaths: (string | undefined)[] = [];
    await publishCloudflareWorkersBuildArtifact({
      projectRoot, monorepoRoot: projectRoot,
      environment: previewBuildsEnvironment({ WRANGLER_OUTPUT_FILE_DIRECTORY: outputDirectory }),
      runCommand: async (command, _args, options) => {
        if (command === process.execPath) return;
        outputPaths.push(options.environment.WRANGLER_OUTPUT_FILE_PATH);
        // Wrangler names its own file in the inherited directory.
        await mkdir(options.environment.WRANGLER_OUTPUT_FILE_DIRECTORY!, { recursive: true });
        await writeFile(join(options.environment.WRANGLER_OUTPUT_FILE_DIRECTORY!, outputFile), JSON.stringify({ type: 'deploy', version_id: WORKER_RELEASE }));
      },
    }, 'preview', 'deploy');

    expect(outputPaths).toEqual([undefined]);
    expect(vi.mocked(recordSentryRelease).mock.calls.map(([, version]) => version)).toEqual([WORKER_RELEASE]);
    // Workers Builds reads the file after the deploy command exits.
    expect(await readdir(outputDirectory)).toEqual([outputFile]);
  });
});

describe('Cloudflare Preview publication', () => {
  /** Publishes Preview while Wrangler reports an upload for `uploadedWorker`; records Wrangler argv up to --config. */
  async function publishPreviewUpload(uploadedWorker: string, gateFailure?: Error) {
    const projectRoot = await temporaryProject();
    const environment = {
      ...previewGatewayVars,
      ...deploymentEnvironment('preview'),
      NODE_ENV: 'test' as const,
      DAOYUAN_ENVIRONMENT: 'preview' as const,
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' as const,
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: browserBuildEnvironment().DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
    };
    const writes: string[][] = [];
    await writePreviewDeploymentFixture(projectRoot, environment);
    const deployment = cloudflareDeploymentProvider.publish({
      projectRoot, monorepoRoot: projectRoot, environment,
      runCommand: async (_command, args, options) => {
        if (args[0] === 'whoami') return;
        if (_command === process.execPath) {
          if (gateFailure) throw gateFailure;
          return;
        }
        writes.push(args.slice(0, args.indexOf('--config')));
        if (args[0] === 'versions' && args[1] === 'upload') {
          await writeFile(options.environment.WRANGLER_OUTPUT_FILE_PATH!, [
            JSON.stringify({ type: 'wrangler-session', version: 1 }),
            JSON.stringify({ type: 'version-upload', worker_name: uploadedWorker, version_id: WORKER_RELEASE }),
          ].join('\n'));
        }
      },
    }, 'preview', { dryRun: false });
    return { deployment, writes };
  }

  it('promotes the selected Preview Worker upload to all traffic, then applies triggers', async () => {
    const { deployment, writes } = await publishPreviewUpload(previewWorkerName);
    await deployment;
    expect(writes).toEqual([['versions', 'upload'], ['versions', 'deploy', `${WORKER_RELEASE}@100%`, '--yes'], ['triggers', 'deploy']]);
  });

  it('does not promote an uploaded version when the current Registry is unreadable', async () => {
    const { deployment, writes } = await publishPreviewUpload(previewWorkerName, new Error('unreadable'));
    await expect(deployment).rejects.toThrow('unreadable');
    expect(writes).toEqual([['versions', 'upload']]);
  });

  it('does not promote an upload Wrangler reports for another Worker', async () => {
    const { deployment, writes } = await publishPreviewUpload('another-worker');
    await expect(deployment).rejects.toThrow('does not identify an uploaded version');
    expect(writes).toEqual([['versions', 'upload']]);
  });
});

describe('Cloudflare Production publication', () => {
  /** Publishes Production directly; records the gate and Wrangler writes in order. */
  async function publishProduction(gate: (projectRoot: string) => Promise<void> = async () => undefined) {
    const projectRoot = await temporaryProject();
    const environment = {
      ...deploymentEnvironment('production'),
      NODE_ENV: 'test' as const,
      DAOYUAN_ENVIRONMENT: 'production' as const,
      WIKI_AI_GATEWAY_ID: 'daoyuan-workshop-wiki' as const,
      SCRIPT_REVIEW_AI_GATEWAY_ID: 'daoyuan-workshop-script-review' as const,
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' as const,
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: browserBuildEnvironment().DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
    };
    await writeProductionArtifactFixture(projectRoot);
    await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL);
    await writeWorkshopDeploymentManifest(join(projectRoot, 'dist/workshop-deployment.json'), 'cloudflare', 'production',
      cloudflareBrowserBuildConfigurationSha256(environment));
    const events: string[] = [];
    const deployment = cloudflareDeploymentProvider.publish({
      projectRoot, monorepoRoot: projectRoot, environment,
      runCommand: async (command, args) => {
        if (args[0] === 'whoami') return;
        if (command === process.execPath) {
          events.push(args.join(' '));
          return gate(projectRoot);
        }
        events.push(args[0]!);
      },
    }, 'production', { dryRun: false });
    return { deployment, events };
  }

  it('proves the Production Registry before deploying', async () => {
    const { deployment, events } = await publishProduction();
    await deployment;
    expect(events).toEqual(['dist/registry-gate.mjs production', 'deploy']);
  });

  it('does not deploy when the Registry gate fails', async () => {
    const { deployment, events } = await publishProduction(async () => { throw new Error('incompatible'); });
    await expect(deployment).rejects.toThrow('incompatible');
    expect(events).toEqual(['dist/registry-gate.mjs production']);
  });

  it('does not deploy a build replaced while the gate ran', async () => {
    const { deployment, events } = await publishProduction(projectRoot => writeWorkshopDeploymentManifest(
      join(projectRoot, 'dist/workshop-deployment.json'), 'cloudflare', 'production', 'f'.repeat(64)));
    await expect(deployment).rejects.toThrow('build changed');
    expect(events).toEqual(['dist/registry-gate.mjs production']);
  });
});

describe('Cloudflare Flagship selection', () => {
  const previewAppId = resolveCloudflareFlagshipAppId('preview', {});

  it('binds Preview Flagship in source and leaves Production to its explicit application', async () => {
    const source = parseJsonc(await readFile(new URL('../../../wrangler.jsonc', import.meta.url), 'utf8'));
    expect(source.env.preview.flagship).toEqual([{
      binding: 'WORKSHOP_ACCESS_FLAGS', app_id: previewAppId, remote: true,
    }]);
    expect(source.env.production.flagship).toEqual([]);
  });

  it.each([undefined, previewAppId, 'invalid'])('rejects Production Flagship application %s', (appId) => {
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
  });

  it('passes the Production application to the build, not to the runtime', async () => {
    const input = parseCloudflareDeploymentInput('production', deploymentEnvironment('production'));
    expect(input.flagshipAppId).toBe(PRODUCTION_FLAGSHIP_APP_ID);
    expect(input.runtimeVariables).not.toHaveProperty('DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID');
    const environment = await isolatedCloudflareBuildEnvironment('/nonexistent-workshop', process.env, 'production', input);
    expect(environment.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID).toBe(PRODUCTION_FLAGSHIP_APP_ID);
  });
});

describe('Cloudflare Production artifact', () => {
  it('accepts the artifact as the build writes it', async () => {
    const projectRoot = await temporaryProject();
    await writeProductionArtifactFixture(projectRoot);
    await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
      .resolves.toMatchObject({
        ai: { binding: 'AI' },
        flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: PRODUCTION_FLAGSHIP_APP_ID }],
      });
  });

  // Wrangler does not inherit these bindings from the local configuration.
  it.each([
    ['without a Worker Loader', { worker_loaders: undefined }, 'lacks its Agent Worker Loader binding'],
    ['with another Worker Loader', { worker_loaders: [{ binding: 'OTHER' }] }, 'lacks its Agent Worker Loader binding'],
    ['without an AI binding', { ai: undefined }, 'lacks its Script Review classifier binding'],
    ['with another AI binding', { ai: { binding: 'WORKSHOP_AI' } }, 'lacks its Script Review classifier binding'],
    ['without a Flagship application', { flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS' }] }, 'Flagship binding'],
    ['with the Preview Flagship application', {
      flagship: [{ binding: 'WORKSHOP_ACCESS_FLAGS', app_id: resolveCloudflareFlagshipAppId('preview', {}) }],
    }, 'Flagship binding'],
  ] as const)('rejects an artifact %s', async (_label, patch, check) => {
    const projectRoot = await temporaryProject();
    await writeProductionArtifactFixture(projectRoot, patch);
    await expect(assertCloudflareDeploymentArtifact(projectRoot, 'production', PRODUCTION_FLAGSHIP_APP_ID))
      .rejects.toThrow(check);
  });
});

describe('Cloudflare Registry deployment hook', () => {
  it('publishes Registry drift only after an active deployment succeeds', async () => {
    const events: string[] = [];
    const prepare = vi.fn(async () => {
      events.push('preflight');
      return { publish: vi.fn(async () => { events.push('registry'); }) };
    });
    const deploy = vi.fn(async () => { events.push('deploy'); });

    await runCloudflareDeploymentWithRegistryHook(true, prepare, deploy, async () => {
      events.push('sentry');
    });

    expect(events).toEqual(['preflight', 'deploy', 'sentry', 'registry']);
  });

  it('does not prepare or publish drift for an upload or dry run', async () => {
    const prepare = vi.fn(async () => ({ publish: vi.fn(async () => undefined) }));
    const upload = vi.fn(async () => undefined);
    await runCloudflareDeploymentWithRegistryHook(false, prepare, upload, vi.fn(async () => undefined));
    expect(prepare).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('does not publish drift or record a release after a failed deployment', async () => {
    const publish = vi.fn(async () => undefined);
    const recordRelease = vi.fn(async () => undefined);
    const deploymentFailure = new Error('deployment failed');
    await expect(runCloudflareDeploymentWithRegistryHook(
      true,
      async () => ({ publish }),
      async () => { throw deploymentFailure; },
      recordRelease,
    )).rejects.toBe(deploymentFailure);
    expect(publish).not.toHaveBeenCalled();
    expect(recordRelease).not.toHaveBeenCalled();
  });

  const queueFailure = new Error('Registry Queue unavailable');
  const sentryFailure = new Error('Sentry unavailable');

  it.each([
    ['registry', [queueFailure], queueFailure],
    ['sentry', [sentryFailure], sentryFailure],
    ['both', [sentryFailure, queueFailure], expect.objectContaining({
      name: 'AggregateError', errors: [sentryFailure, queueFailure],
    })],
  ] as const)('runs both post-deploy actions and reports failures when %s fails', async (_label, failures, rejection) => {
    const deploy = vi.fn(async () => undefined);
    const publish = vi.fn(async () => { if (failures.includes(queueFailure)) throw queueFailure; });
    const recordRelease = vi.fn(async () => { if (failures.includes(sentryFailure)) throw sentryFailure; });

    await expect(runCloudflareDeploymentWithRegistryHook(true, async () => ({ publish }), deploy, recordRelease))
      .rejects.toEqual(rejection);
    expect(deploy).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledOnce();
    expect(recordRelease).toHaveBeenCalledOnce();
  });
});

describe('Cloudflare development artifact', () => {
  it('accepts the artifact as the build writes it', async () => {
    const projectRoot = await temporaryProject();
    await writeDevelopmentArtifactFixture(projectRoot);
    await expect(assertCloudflareDevelopmentArtifact(projectRoot)).resolves.toMatchObject({
      images: { binding: 'IMAGES', remote: true },
      containers: [sandboxContainer('daoyuan-workshop-local')],
    });
  });

  // Containers are not inherited, so another environment's application is a missing one.
  it.each([
    ['no Sandbox container', { containers: undefined }, 'lacks its Script Review Sandbox container'],
    ['another environment\'s Sandbox container', { containers: [sandboxContainer(previewWorkerName)] }, 'lacks its Script Review Sandbox container'],
    ['local-only Images', { remoteImages: false }, 'development configuration is invalid'],
    ['Queue bindings', {
      queues: { producers: [{ binding: 'WORKSHOP_ASSET_EXPIRY_QUEUE', queue: 'daoyuan-workshop-preview-asset-expiry' }] },
    }, 'development configuration is invalid'],
    ['Queue HTTP credentials', {
      variables: { [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]: ACCOUNT_ID },
    }, 'development configuration is invalid'],
  ] as const)('rejects %s', async (_label, options: DevelopmentArtifactOptions, check) => {
    const projectRoot = await temporaryProject();
    await writeDevelopmentArtifactFixture(projectRoot, options);
    await expect(assertCloudflareDevelopmentArtifact(projectRoot)).rejects.toThrow(check);
  });

  it('requires the Sandbox image sources to exist', async () => {
    const projectRoot = await temporaryProject();
    await writeDevelopmentArtifactFixture(projectRoot);
    await rm(join(projectRoot, 'containers/script-review/Dockerfile'));
    await expect(assertCloudflareDevelopmentArtifact(projectRoot)).rejects.toThrow('artifact files are unavailable');
  });
});

describe('Cloudflare browser build artifact', () => {
  it.each(['entry', 'reachable-import'] as const)('attests trust values in the Registry %s chunk', async (registryTrustLocation) => {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL, { registryTrustLocation });
    await expect(assertCloudflareBrowserBuildArtifact(projectRoot, environment)).resolves.toBeUndefined();
  });

  it('rejects trust values only in a chunk the Registry cannot reach', async () => {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL, { registryTrustLocation: 'unreachable-chunk' });
    await expect(assertCloudflareBrowserBuildArtifact(projectRoot, environment))
      .rejects.toThrow('does not match deployment input');
  });

  it('rejects a Registry chunk built with other trust values', async () => {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL);
    await writeFile(
      join(projectRoot, 'dist/client/workshop-static/_next/static/chunks/registry.js'),
      'https://objects.preview.cf.example/',
    );
    await expect(assertCloudflareBrowserBuildArtifact(projectRoot, environment))
      .rejects.toThrow('does not match deployment input');
  });

  it('fingerprints the browser build configuration as a SHA-256 digest', () => {
    expect(cloudflareBrowserBuildConfigurationSha256(browserBuildEnvironment())).toMatch(/^[a-f0-9]{64}$/u);
  });

  it('accepts the hashed Worker path Vite resolves against the current client module', async () => {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writeBrowserBuildFixture(projectRoot, environment, WORKER_URL, { workerBaseExpression: '``+import.meta.url' });
    await expect(assertCloudflareBrowserBuildArtifact(projectRoot, environment)).resolves.toBeUndefined();
  });

  it.each([
    ['dynamic base', WORKER_URL, { workerBaseExpression: 'otherOrigin' }],
    ['import-meta URL rewritten against a file build root', WORKER_URL, { workerBaseExpression: '"file:///ROOT/preview-worker-provider.ts"' }],
    ['file URL', 'file:///private/_next/static/workers/0a1b2c3d-fixture.js', {}],
    ['blob URL', 'blob:https://preview.example/_next/static/workers/0a1b2c3d-fixture.js', {}],
    ['cross-origin URL', 'https://assets.example/_next/static/workers/0a1b2c3d-fixture.js', {}],
    ['unhashed same-build path', '/workshop-static/_next/static/workers/preview.js', {}],
    ['missing Worker asset', WORKER_URL, { writeWorkerAsset: false }],
    // #1288: Chrome for Android rejected this bare path inside the Preview Worker.
    ['root-relative nested resolver path', WORKER_URL, {
      resolverWorkerReference: `new Worker(\`${RESOLVER_WORKER_URL}\`,{name:\`resolver\`})`,
    }],
    ['nested resolver resolved against another base', WORKER_URL, {
      resolverWorkerReference: `new Worker(new URL(\`${RESOLVER_WORKER_URL}\`,otherOrigin),{type:\`module\`})`,
    }],
    ['Preview Worker without a nested resolver', WORKER_URL, { resolverWorkerReference: 'undefined' }],
    ['nested resolver that constructs itself', WORKER_URL, {
      resolverWorkerReference: `new Worker(new URL(\`${WORKER_URL}\`,self.location.href))`,
    }],
    ['missing nested resolver asset', WORKER_URL, { writeResolverWorkerAsset: false }],
  ] as const)('rejects a %s in the Preview Worker artifact', async (_label, workerUrl, options: BrowserBuildOptions) => {
    const projectRoot = await temporaryProject();
    const environment = browserBuildEnvironment();
    await writeBrowserBuildFixture(projectRoot, environment, workerUrl, options);
    await expect(assertCloudflareBrowserBuildArtifact(projectRoot, environment))
      .rejects.toThrow(/Preview Worker artifact/u);
  });
});

describe('Cloudflare Wrangler arguments', () => {
  // Workers Builds keeps dashboard runtime bindings without treating them as conflicts.
  it.each([
    ['deploy', ['deploy']],
    ['upload', ['versions', 'upload']],
  ] as const)('%s a Workers Builds artifact with the compatibility tag and kept vars', (action, command) => {
    expect(cloudflareWorkersDeployArguments(PROJECT_ROOT, action)).toEqual([
      ...command,
      '--config', `${PROJECT_ROOT}/dist/server/wrangler.json`,
      '--cwd', PROJECT_ROOT,
      '--keep-vars',
      '--tag', workshopCloudflareDatabaseCompatibilityTag,
    ]);
  });

  // A local deploy materializes every var, which allows the explicit secret-to-var migration.
  it.each([
    [false, []],
    [true, ['--dry-run']],
  ] as const)('deploys locally without kept vars (dry run: %s)', (dryRun, extra) => {
    expect(cloudflareDirectDeployArguments(PROJECT_ROOT, '/tmp/workshop/wrangler.json', dryRun)).toEqual([
      'deploy',
      '--config', '/tmp/workshop/wrangler.json',
      '--cwd', PROJECT_ROOT,
      '--tag', workshopCloudflareDatabaseCompatibilityTag,
      ...extra,
    ]);
  });
});

describe('Cloudflare deployment input', () => {
  it('isolates the public Workers Builds input from runtime variables', async () => {
    const projectRoot = await temporaryProject();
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

    expect(environment).toMatchObject({
      ...input,
      DAOYUAN_AUTH_SESSION_SECRET: '',
      STORAGE_PROD_DATABASE_URL: '',
      VERCEL_ENV: '',
      SENTRY_AUTH_TOKEN: '',
    });
  });

  it('projects only the selected Preview runtime bindings', () => {
    const input = parseCloudflareDeploymentInput('preview', deploymentEnvironment('preview'));

    expect(input.accountId).toBe(ACCOUNT_ID);
    expect(input.apiToken).toBe('cloudflare-api-token');
    expect(Object.keys(input.runtimeVariables).sort()).toEqual(
      [...cloudflareRuntimeVariableNames.preview].sort(),
    );
    for (const secret of ['CLOUDFLARE_API_TOKEN', 'CRON_SECRET', 'STORAGE_PROD_DATABASE_URL', 'STORAGE_PREVIEW_DATABASE_URL']) {
      expect(input.runtimeVariables).not.toHaveProperty(secret);
    }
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
      PROJECT_ROOT,
      generatedConfig({ name: previewWorkerName }),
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
    expect(config.vars).not.toHaveProperty('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED');
    expect(config.vars).not.toHaveProperty('NEXT_PUBLIC_SENTRY_DSN');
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
});

describe('Cloudflare deployment config materialization', () => {
  const productionInput = () => parseCloudflareDeploymentInput('production', deploymentEnvironment('production'));

  it('materializes every selected runtime value as a plaintext Worker var', () => {
    const input = productionInput();
    const config = materializeCloudflareDeploymentConfig(
      PROJECT_ROOT,
      generatedConfig({ vars: { DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' } }),
      input,
    );

    expect(config).not.toHaveProperty('secrets');
    expect(config).toMatchObject({
      account_id: ACCOUNT_ID,
      vars: input.runtimeVariables,
      main: `${PROJECT_ROOT}/dist/server/index.js`,
      assets: { directory: `${PROJECT_ROOT}/dist/client` },
    });
  });

  it('materializes container image sources at absolute paths', () => {
    const config = materializeCloudflareDeploymentConfig(
      PROJECT_ROOT,
      generatedConfig({ containers: [sandboxContainer('daoyuan-workshop')] }),
      productionInput(),
    );

    expect(config.containers).toEqual([{
      ...sandboxContainer('daoyuan-workshop'),
      images: {
        'script-review': {
          dockerfile: `${PROJECT_ROOT}/containers/script-review/Dockerfile`,
          build_context: `${PROJECT_ROOT}/containers/script-review`,
        },
      },
    }]);
  });

  it('leaves a published container image as its pinned reference', () => {
    const image = `registry.cloudflare.com/${ACCOUNT_ID}/daoyuan-workshop-script-review@sha256:${'a'.repeat(64)}`;
    const container = { ...sandboxContainer('daoyuan-workshop'), images: { 'script-review': { image } } };
    const config = materializeCloudflareDeploymentConfig(
      PROJECT_ROOT,
      generatedConfig({ containers: [container] }),
      productionInput(),
    );

    expect(config.containers).toEqual([container]);
  });
});

describe('Cloudflare development environment', () => {
  const HYPERDRIVE_URL = 'postgresql://user:password@example-pooler.neon.tech/database?sslmode=require';
  const LOCAL_ORIGINS = [
    'DAOYUAN_AUTH_ORIGIN="http://127.0.0.1:3000"',
    'PUBLIC_SITE_ORIGIN="http://127.0.0.1:3000"',
  ];

  /** Preview, development and contaminated local env files as an operator keeps them. */
  async function developmentProject(developmentLines: readonly string[] = LOCAL_ORIGINS) {
    const projectRoot = await temporaryProject();
    const preview = deploymentEnvironment('preview');
    preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY = JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: [{ keyId: 'preview-v1', algorithm: 'Ed25519' }],
      },
    });
    await writeFile(
      join(projectRoot, '.env.cloudflare.preview'),
      Object.entries({ ...preview, STORAGE_PREVIEW_DATABASE_URL: HYPERDRIVE_URL })
        .map(([name, value]) => `${name}="${value}"`).join('\n'),
      'utf8',
    );
    await writeFile(join(projectRoot, '.env.cloudflare.development'), developmentLines.join('\n'), 'utf8');
    await writeFile(
      join(projectRoot, '.env.local'),
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY="contaminated"\nCRON_SECRET="production-only"\n',
      'utf8',
    );
    return { projectRoot, preview };
  }

  async function developmentEnvironment() {
    const { projectRoot, preview } = await developmentProject();
    const environment = await cloudflareDevelopmentEnvironment(projectRoot, {
      ...process.env,
      DAOYUAN_DEV_PORT_OFFSET: '',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: 'inherited',
      DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI: 'true',
      DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS: 'false',
      VERCEL_ENV: 'production',
    });
    return { environment, preview };
  }

  it('runs development with the isolated Preview trust and secret set', async () => {
    const { environment, preview } = await developmentEnvironment();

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
      CRON_SECRET: '',
      VERCEL_ENV: '',
      // Only the Script Review opt-ins that are on reach the Vite config.
      DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI: 'true',
      DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS: '',
      [WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE]: HYPERDRIVE_URL,
    });
  });

  it('writes development vars without account credentials or production secrets', async () => {
    const { environment, preview } = await developmentEnvironment();
    const devVars = formatCloudflareDevelopmentVariables(environment);

    expect(devVars).toContain(
      `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN='${preview.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN}'`,
    );
    for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE, 'CRON_SECRET']) {
      expect(devVars).not.toContain(name);
    }
    expect(parseDotenv(devVars)).toMatchObject({
      DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
      PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
      [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]: preview.CLOUDFLARE_ACCOUNT_ID,
      [WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE]: preview.CLOUDFLARE_API_TOKEN,
    });
  });

  it('reads the env files cloud setup writes as written', () => {
    const values = { PLAIN: 'value', JSON: '{"keys":[{"id":"a\'b"}]}', BOTH: 'it\'s "quoted"', EMPTY: '' };
    expect(parseDotenv(formatLocalEnvironmentFile(values))).toEqual(values);
  });

  it('refuses a development file that overrides a Preview-only secret', async () => {
    const { projectRoot } = await developmentProject([...LOCAL_ORIGINS, 'CRON_SECRET="must-not-override-preview"']);
    await expect(cloudflareDevelopmentEnvironment(projectRoot, process.env)).rejects.toMatchObject({
      name: 'ZodError', issues: [expect.objectContaining({ code: 'unrecognized_keys', keys: ['CRON_SECRET'] })],
    });
  });

  it('reads Preview inputs from environment variables when a cloud session has no files', async () => {
    const { projectRoot, preview } = await developmentProject();
    await Promise.all(['.env.cloudflare.preview', '.env.cloudflare.development'].map(
      (file) => rm(join(projectRoot, file)),
    ));
    await writeFile(
      join(projectRoot, '.env.cloudflare.example'),
      Object.keys({ ...preview, STORAGE_PREVIEW_DATABASE_URL: '' }).map((name) => `${name}=`).join('\n'),
      'utf8',
    );
    await writeFile(join(projectRoot, '.env.cloudflare.development.example'), LOCAL_ORIGINS.join('\n'), 'utf8');
    const environment = await cloudflareDevelopmentEnvironment(projectRoot, {
      ...process.env,
      ...preview,
      STORAGE_PREVIEW_DATABASE_URL: HYPERDRIVE_URL,
      DAOYUAN_DEV_PORT_OFFSET: '',
      CRON_SECRET: 'not-a-preview-input',
    });

    expect(environment).toMatchObject({
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
        preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
      DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
      PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
      CLOUDFLARE_ACCOUNT_ID: preview.CLOUDFLARE_ACCOUNT_ID,
      CRON_SECRET: '',
      [WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE]: HYPERDRIVE_URL,
    });
  });
});
