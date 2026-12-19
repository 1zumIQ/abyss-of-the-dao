import { build as bundle } from 'esbuild';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  access,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { z } from 'zod';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import {
  parseCloudflareDeployedVersion,
  prepareSentrySourceMaps,
  readSentryBuildMetadata,
  readSentrySourceRevision,
  readSentryUploadConfiguration,
  recordSentryRelease,
  SENTRY_SOURCE_MAPS_ENV,
  uploadSentrySourceMaps,
  writeSentryBuildMetadata,
} from '@daoyuan/cli/sentry';

import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';
import { containedArtifactPath } from '@daoyuan/workers-builds/artifact';
import { readWranglerSource, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';

import {
  cloudflareRuntimeVariableNames,
  isCloudflareVariable,
  isolatedCloudflareBuildEnvironment,
  localCloudflareBuildEnvironment,
  parseCloudflareDeploymentInput,
  readCloudflareDeploymentInput,
  resolveCloudflareFlagshipAppId,
  type CloudflareDeploymentInput,
  WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE,
  WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE,
} from '../../environment/cloudflare-environment';
import {
  assertWorkshopDeploymentManifest,
  writeWorkshopDeploymentManifest,
  type WorkshopDeploymentContext,
  type WorkshopDeploymentProvider,
  type WorkshopDeploymentTarget,
} from '../contracts';
import {
  workshopCloudflareDatabaseCompatibilityTag,
} from '@daoyuan/database/tooling/workshop/deployment-compatibility';
import {
  prepareWorkshopRegistryDeploymentHook,
  type WorkshopRegistryDeploymentHook,
} from '../registry-metadata-hook';
import { withoutBuildCacheCredentials, workersBuildCache } from '@daoyuan/workers-builds/cache';
import { captureWranglerOutput } from '@daoyuan/workers-builds/wrangler-output';

const generatedQueueProducerSchema = z.looseObject({
  binding: z.string().min(1),
  queue: z.string().min(1),
});

export async function runCloudflareDeploymentWithRegistryHook(
  enabled: boolean,
  prepareRegistryHook: () => Promise<WorkshopRegistryDeploymentHook>,
  deploy: () => Promise<void>,
  recordRelease?: () => Promise<void>,
): Promise<void> {
  const registryHook = enabled ? await prepareRegistryHook() : null;
  await deploy();
  if (!registryHook) return;

  const results = await Promise.allSettled([
    recordRelease?.(),
    registryHook.publish(),
  ]);
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length === 1) throw failures[0].reason;
  if (failures.length > 1) {
    throw new AggregateError(
      failures.map((failure): unknown => failure.reason),
      'Worker was deployed, but Sentry release tracking and Registry Queue handoff failed',
    );
  }
}

const generatedQueueConsumerSchema = z.looseObject({
  queue: z.string().min(1),
  dead_letter_queue: z.string().min(1),
  max_batch_size: z.number().int().positive(),
  max_batch_timeout: z.number().int().positive(),
  max_retries: z.number().int().nonnegative(),
  max_concurrency: z.number().int().positive(),
});
const generatedQueuesSchema = z.looseObject({
  producers: z.array(generatedQueueProducerSchema),
  consumers: z.array(generatedQueueConsumerSchema).optional(),
});
const sourceWranglerQueueSchema = z.looseObject({
  env: z.object({
    preview: z.looseObject({ queues: generatedQueuesSchema }),
    production: z.looseObject({ queues: generatedQueuesSchema }),
  }),
});

const SCRIPT_REVIEW_SANDBOX_CLASS = 'WorkshopScriptReviewSandbox';

/**
 * A container image is either published already and pinned by digest, which a
 * deployment only references, or a Dockerfile beside the App that Wrangler
 * builds with Docker while deploying.
 */
const dockerfileContainerImageSchema = z.looseObject({ dockerfile: z.string(), build_context: z.string().optional() });
const generatedContainerImageSchema = z.union([
  dockerfileContainerImageSchema,
  z.looseObject({ image: z.string() }),
]);

function isDockerfileContainerImage(
  image: z.infer<typeof generatedContainerImageSchema>,
): image is z.infer<typeof dockerfileContainerImageSchema> {
  return typeof image.dockerfile === 'string';
}

const generatedContainersSchema = z.array(z.looseObject({
  name: z.string(),
  class_name: z.string().optional(),
  images: z.record(z.string(), generatedContainerImageSchema).optional(),
}));

const generatedWranglerConfigSchema = z.looseObject({
  name: z.string(),
  keep_vars: z.literal(true),
  main: z.string(),
  assets: z.looseObject({
    directory: z.string(),
  }),
  images: z.looseObject({
    binding: z.literal('IMAGES'),
    remote: z.boolean().optional(),
  }),
  queues: generatedQueuesSchema.optional(),
  containers: generatedContainersSchema.optional(),
  flagship: z.array(z.looseObject({
    binding: z.string(),
    app_id: z.string().optional(),
  })).optional(),
  ai: z.looseObject({ binding: z.string() }).optional(),
  vars: z.record(z.string(), z.unknown()),
  env: z.never().optional(),
});

const viteClientManifestSchema = z.record(
  z.string(),
  z.object({
    assets: z.array(z.string().min(1)).optional(),
    dynamicImports: z.array(z.string().min(1)).optional(),
    file: z.string().min(1),
    imports: z.array(z.string().min(1)).optional(),
    name: z.string().optional(),
  }),
);

const WORKSHOP_REGISTRY_CLIENT_CHUNK_NAME =
  'WorkshopConsumerRegistryProvider';
// The App's platform Worker factory is a dynamic client entry whose manifest
// key is its source path; bundling may inline the Preview Provider composition
// into a client-reference group, so its chunk name is not a stable anchor.
const WORKSHOP_PREVIEW_WORKER_PROVIDER_ENTRY =
  'src/platform/providers/client/cloudflare/preview-worker.ts';
// Vinext emits Web Workers under its managed workers directory with hash-only
// names, so the Worker factory's closure, not the file name, identifies it.
const WORKSHOP_PREVIEW_WORKER_ASSET_PATTERN =
  /(?:^|\/)_next\/static\/workers\/[a-f0-9]{8}-[A-Za-z0-9_-]+\.js$/u;
const DIRECT_WORKER_CONSTRUCTOR_URL_PATTERN =
  /new\s+Worker\s*\(\s*(["'`])([^"'`]+)\1/gu;
// Vite marks a nested Worker's URL with a `@vite-ignore` comment.
const BASED_WORKER_CONSTRUCTOR_URL_PATTERN =
  /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*(?:\/\*[^*]*\*\/\s*)?(["'`])([^"'`]+)\1\s*,\s*([^)]+)\)/gu;
// Vite can stringify import.meta.url with an empty string before resolving the hashed path;
// inside a Worker it resolves against the Worker's own location instead.
// A literal origin or file URL would instead bind the Worker to the build machine or another site.
const MODULE_URL_BASE_PATTERN = /^(?:(["'`])\1\s*\+\s*)?(?:import\.meta\.url|self\.location\.href)$/u;

type CloudflareBrowserBuildConfiguration = Readonly<{
  buildConfigurationSha256: string;
  contentBaseUrl: string;
  publicKeyRegistryJson: string;
}>;

type GeneratedWranglerConfig = z.infer<
  typeof generatedWranglerConfigSchema
>;

export {
  cloudflareRuntimeVariableNames,
  parseCloudflareDeploymentInput,
};

function hasDevelopmentQueueVariables(config: GeneratedWranglerConfig): boolean {
  return [
    WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE,
    WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE,
  ].some((name) => Object.hasOwn(config.vars, name));
}

function hasQueueBindings(config: GeneratedWranglerConfig): boolean {
  return config.queues !== undefined
    && (
      config.queues.producers.length > 0
      || (config.queues.consumers?.length ?? 0) > 0
    );
}

function comparableQueues(queues: z.output<typeof generatedQueuesSchema>) {
  return {
    producers: queues.producers.map(({ binding, queue }) => ({ binding, queue })),
    consumers: (queues.consumers ?? []).map((consumer) => ({
      queue: consumer.queue,
      dead_letter_queue: consumer.dead_letter_queue,
      max_batch_size: consumer.max_batch_size,
      max_batch_timeout: consumer.max_batch_timeout,
      max_retries: consumer.max_retries,
      max_concurrency: consumer.max_concurrency,
    })),
  };
}

function assertCloudflareDeploymentQueues(
  source: unknown,
  config: GeneratedWranglerConfig,
  target: WorkshopDeploymentTarget,
): void {
  const queues = config.queues;
  if (!queues?.consumers) {
    throw new Error('Generated Cloudflare Workshop Queue configuration is invalid');
  }
  const parsed = sourceWranglerQueueSchema.safeParse(source);
  if (
    !parsed.success
    || canonicalizeJson(comparableQueues(queues))
      !== canonicalizeJson(comparableQueues(parsed.data.env[target].queues))
  ) {
    throw new Error('Generated Cloudflare Workshop Queue configuration is invalid');
  }
}

function artifactManifestPath(projectRoot: string): string {
  return resolve(projectRoot, 'dist/workshop-deployment.json');
}

function generatedWranglerConfigPath(projectRoot: string): string {
  return resolve(projectRoot, 'dist/server/wrangler.json');
}

function readCloudflareBrowserBuildConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): CloudflareBrowserBuildConfiguration {
  const registry = dymodPublicKeyRegistryCodec.safeDecodeJson(
    environment.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY ?? '',
  );
  const publicBlobOrigin = z.url().safeParse(
    environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN,
  );
  const publicSiteOrigin = z.url().safeParse(environment.PUBLIC_SITE_ORIGIN);
  if (!registry.success || !publicBlobOrigin.success || !publicSiteOrigin.success) {
    throw new Error('Cloudflare Workshop browser build configuration is invalid');
  }
  const publicKeyRegistryJson = dymodPublicKeyRegistryCodec.encodeJson(
    registry.data.data,
  );
  const contentBaseUrl = `${publicBlobOrigin.data}/`;
  const fingerprintInput = canonicalizeJson({
    contentBaseUrl,
    publicKeyRegistryJson,
    publicSiteOrigin: publicSiteOrigin.data,
  });
  return Object.freeze({
    buildConfigurationSha256: createHash('sha256')
      .update(fingerprintInput)
      .digest('hex'),
    contentBaseUrl,
    publicKeyRegistryJson,
  });
}

export function cloudflareBrowserBuildConfigurationSha256(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  return readCloudflareBrowserBuildConfiguration(environment)
    .buildConfigurationSha256;
}

export function relocateCloudflareArtifactConfig(
  projectRoot: string,
  generatedConfig: GeneratedWranglerConfig,
): GeneratedWranglerConfig {
  const serverRoot = resolve(projectRoot, 'dist/server');
  return {
    ...generatedConfig,
    main: resolve(serverRoot, generatedConfig.main),
    assets: {
      ...generatedConfig.assets,
      directory: resolve(serverRoot, generatedConfig.assets.directory),
    },
    // The materialized config is written elsewhere, so image paths must not stay relative.
    ...(generatedConfig.containers === undefined ? {} : {
      containers: generatedConfig.containers.map((container) => ({
        ...container,
        ...(container.images === undefined ? {} : {
          images: Object.fromEntries(Object.entries(container.images).map(([name, image]) => [name, isDockerfileContainerImage(image) ? {
            ...image,
            dockerfile: resolve(serverRoot, image.dockerfile),
            ...(image.build_context === undefined ? {} : { build_context: resolve(serverRoot, image.build_context) }),
          } : image])),
        }),
      })),
    }),
  };
}

export function materializeCloudflareDeploymentConfig(
  projectRoot: string,
  generatedConfig: GeneratedWranglerConfig,
  input: CloudflareDeploymentInput,
): Record<string, unknown> {
  return {
    ...relocateCloudflareArtifactConfig(projectRoot, generatedConfig),
    account_id: input.accountId,
    vars: {
      ...generatedConfig.vars,
      ...input.runtimeVariables,
    },
  };
}

export function cloudflareWorkersDeployArguments(
  projectRoot: string,
  action: 'deploy' | 'upload',
): readonly string[] {
  return [
    ...(action === 'deploy' ? ['deploy'] : ['versions', 'upload']),
    '--config',
    generatedWranglerConfigPath(projectRoot),
    '--cwd',
    projectRoot,
    '--tag',
    workshopCloudflareDatabaseCompatibilityTag,
    '--keep-vars',
  ];
}

export function cloudflareDirectDeployArguments(
  projectRoot: string,
  configPath: string,
  dryRun: boolean,
): readonly string[] {
  return [
    'deploy',
    '--config',
    configPath,
    '--cwd',
    projectRoot,
    '--tag',
    workshopCloudflareDatabaseCompatibilityTag,
    ...(dryRun ? ['--dry-run'] : []),
  ];
}

const wranglerVersionUploadSchema = z.object({
  type: z.literal('version-upload'),
  worker_name: z.string(),
  version_id: z.uuid(),
});

function uploadedPreviewVersion(output: string, workerName: string): string {
  for (const line of output.trim().split('\n').reverse()) {
    const result = wranglerVersionUploadSchema.safeParse(JSON.parse(line) as unknown);
    if (result.success && result.data.worker_name === workerName) return result.data.version_id;
  }
  throw new Error(`Wrangler output does not identify an uploaded version for ${workerName}`);
}

function assertArtifactPath(
  baseDirectory: string,
  allowedRoot: string,
  path: string,
  description: string,
): string {
  const absolutePath = containedArtifactPath(baseDirectory, allowedRoot, path);
  if (absolutePath === null) throw new Error(`Cloudflare ${description} path is invalid`);
  return absolutePath;
}

type ViteClientManifest = z.infer<typeof viteClientManifestSchema>;

function reachableManifestEntries(
  manifest: ViteClientManifest,
  entryKey: string,
  invalidArtifactMessage: string,
): readonly ViteClientManifest[string][] {
  const entries: ViteClientManifest[string][] = [];
  const pending = [entryKey];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const key = pending.pop();
    if (key === undefined || visited.has(key)) continue;
    visited.add(key);
    const entry = manifest[key];
    if (!entry) {
      throw new Error(invalidArtifactMessage);
    }
    entries.push(entry);
    pending.push(...(entry.imports ?? []), ...(entry.dynamicImports ?? []));
  }
  return entries;
}

async function readManifestArtifactClosure(
  clientRoot: string,
  manifest: ViteClientManifest,
  entryKey: string,
  description: string,
  invalidArtifactMessage: string,
  unavailableArtifactMessage: string,
): Promise<Readonly<{
  entries: readonly ViteClientManifest[string][];
  chunks: readonly string[];
}>> {
  const reachable = reachableManifestEntries(
    manifest,
    entryKey,
    invalidArtifactMessage,
  );
  const chunks = await Promise.all(reachable.map(async (entry) => {
    const chunkPath = assertArtifactPath(
      clientRoot,
      clientRoot,
      entry.file,
      description,
    );
    try {
      return await readFile(chunkPath, 'utf8');
    } catch (error) {
      throw new Error(unavailableArtifactMessage, { cause: error });
    }
  }));
  return Object.freeze({ entries: reachable, chunks });
}

async function assertCloudflarePreviewWorkerArtifact(
  clientRoot: string,
  manifest: ViteClientManifest,
): Promise<string> {
  if (!Object.hasOwn(manifest, WORKSHOP_PREVIEW_WORKER_PROVIDER_ENTRY)) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is unavailable');
  }
  const closure = await readManifestArtifactClosure(
    clientRoot,
    manifest,
    WORKSHOP_PREVIEW_WORKER_PROVIDER_ENTRY,
    'Preview Worker provider chunk',
    'Cloudflare Workshop Preview Worker artifact is invalid',
    'Cloudflare Workshop Preview Worker artifact is unavailable',
  );
  const worker = soleWorkerReference(closure.chunks, 'page');
  const resolvedWorkerUrl = worker.resolved;
  const workerAsset = resolvedWorkerUrl.pathname.slice(1);
  const declaredWorkerAssets = [...new Set(closure.entries.flatMap(
    (entry) => (entry.assets ?? []).filter(
      (asset) => WORKSHOP_PREVIEW_WORKER_ASSET_PATTERN.test(asset),
    ),
  ))];
  if (
    declaredWorkerAssets.length > 1
    || (
      declaredWorkerAssets.length === 1
      && declaredWorkerAssets[0] !== workerAsset
    )
  ) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is invalid');
  }
  const workerAssetPath = assertArtifactPath(
    clientRoot,
    clientRoot,
    workerAsset,
    'Preview Worker asset',
  );
  try {
    await access(workerAssetPath, constants.R_OK);
  } catch (error) {
    throw new Error(
      'Cloudflare Workshop Preview Worker artifact is unavailable',
      { cause: error },
    );
  }
  await assertNestedResolverWorker(clientRoot, workerAssetPath, workerAsset);
  return resolvedWorkerUrl.pathname;
}

type WorkerReference = Readonly<{ base: string | null; url: string; resolved: URL }>;

/**
 * The one hashed same-origin Worker a script constructs. A Worker realm must
 * resolve the path against its own location first: Chrome for Android has
 * rejected a bare root-relative path in a nested `new Worker` (#1288).
 */
function soleWorkerReference(
  scripts: readonly string[],
  realm: 'page' | 'worker',
): WorkerReference {
  const site = 'https://workshop-artifact.invalid';
  const references = scripts.flatMap((script) => [
    ...[...script.matchAll(DIRECT_WORKER_CONSTRUCTOR_URL_PATTERN)].map(
      (match) => ({ base: null, url: match[2]! }),
    ),
    ...[...script.matchAll(BASED_WORKER_CONSTRUCTOR_URL_PATTERN)].map(
      (match) => ({ base: match[3]!.trim(), url: match[2]! }),
    ),
  ]).flatMap(({ base, url }) => {
    const resolved = URL.parse(url, site);
    return resolved && WORKSHOP_PREVIEW_WORKER_ASSET_PATTERN.test(resolved.pathname)
      ? [{ base, url, resolved }]
      : [];
  });
  const reference = references[0];
  if (
    !reference || references.length !== 1
    || (reference.base === null ? realm === 'worker' : !MODULE_URL_BASE_PATTERN.test(reference.base))
    || reference.resolved.origin !== site
    || reference.resolved.pathname !== reference.url
  ) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is invalid');
  }
  return reference;
}

async function assertNestedResolverWorker(
  clientRoot: string,
  previewWorkerPath: string,
  previewWorkerAsset: string,
): Promise<void> {
  let previewWorker: string;
  try {
    previewWorker = await readFile(previewWorkerPath, 'utf8');
  } catch (error) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is unavailable', { cause: error });
  }
  const resolverAsset = soleWorkerReference([previewWorker], 'worker').resolved.pathname.slice(1);
  if (resolverAsset === previewWorkerAsset) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is invalid');
  }
  try {
    await access(
      assertArtifactPath(clientRoot, clientRoot, resolverAsset, 'Preview resolver Worker asset'),
      constants.R_OK,
    );
  } catch (error) {
    throw new Error('Cloudflare Workshop Preview Worker artifact is unavailable', { cause: error });
  }
}

async function readCloudflareClientManifest(clientRoot: string): Promise<ViteClientManifest> {
  let manifestInput: unknown;
  try {
    manifestInput = JSON.parse(await readFile(
      resolve(clientRoot, '.vite/manifest.json'),
      'utf8',
    )) as unknown;
  } catch (error) {
    throw new Error(
      'Cloudflare Workshop client artifact manifest is unavailable',
      { cause: error },
    );
  }
  const manifest = viteClientManifestSchema.safeParse(manifestInput);
  if (!manifest.success) {
    throw new Error('Cloudflare Workshop client artifact manifest is unavailable');
  }
  return manifest.data;
}

/** The same-origin path of the built Preview Worker, validated like a deployment artifact. */
export async function readCloudflarePreviewWorkerPath(projectRoot: string): Promise<string> {
  const clientRoot = resolve(projectRoot, 'dist/client');
  return assertCloudflarePreviewWorkerArtifact(clientRoot, await readCloudflareClientManifest(clientRoot));
}

export async function assertCloudflareBrowserBuildArtifact(
  projectRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  const clientRoot = resolve(projectRoot, 'dist/client');
  const manifest = { data: await readCloudflareClientManifest(clientRoot) };
  const registryEntries = Object.entries(manifest.data).filter(
    ([, entry]) => entry.name === WORKSHOP_REGISTRY_CLIENT_CHUNK_NAME,
  );
  if (registryEntries.length !== 1) {
    throw new Error('Cloudflare Workshop Registry client artifact is unavailable');
  }
  const expected = readCloudflareBrowserBuildConfiguration(environment);
  const closure = await readManifestArtifactClosure(
    clientRoot,
    manifest.data,
    registryEntries[0]![0],
    'Registry client chunk',
    'Cloudflare Workshop Registry client artifact is unavailable',
    'Cloudflare Workshop Registry client artifact is unavailable',
  );
  if (
    !closure.chunks.some(
      (chunk) => chunk.includes(expected.publicKeyRegistryJson),
    )
    || !closure.chunks.some((chunk) => chunk.includes(expected.contentBaseUrl))
  ) {
    throw new Error(
      'Cloudflare Workshop browser trust artifact does not match deployment input',
    );
  }
  await assertCloudflarePreviewWorkerArtifact(clientRoot, manifest.data);
}

export async function assertCloudflareDeploymentArtifact(
  projectRoot: string,
  target: WorkshopDeploymentTarget,
  productionFlagshipAppId?: string,
): Promise<GeneratedWranglerConfig> {
  const expectedFlagshipAppId = resolveCloudflareFlagshipAppId(target, {
    DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: productionFlagshipAppId,
  });
  const config = await readCloudflareArtifactConfig(projectRoot);
  if (config.flagship?.find((entry) => entry.binding === 'WORKSHOP_ACCESS_FLAGS')
    ?.app_id !== expectedFlagshipAppId) {
    throw new Error('Generated Cloudflare Workshop Flagship binding does not match the selected environment');
  }
  const source = readWranglerSource(projectRoot);
  if (
    config.name !== wranglerWorkerName(source, target)
    || config.vars.DAOYUAN_ENVIRONMENT !== target
    || config.vars.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || hasDevelopmentQueueVariables(config)
  ) {
    throw new Error('Generated Cloudflare Workshop configuration targets another selection');
  }
  assertCloudflareDeploymentQueues(source, config, target);
  assertScriptReviewSandbox(config);
  assertScriptReviewClassifier(config);
  await assertCloudflareArtifactFiles(projectRoot, config);
  return config;
}

export async function assertCloudflareDevelopmentArtifact(
  projectRoot: string,
): Promise<GeneratedWranglerConfig> {
  const config = await readCloudflareArtifactConfig(projectRoot);
  if (
    config.name !== wranglerWorkerName(readWranglerSource(projectRoot), '')
    || config.vars.DAOYUAN_ENVIRONMENT !== 'development'
    || config.vars.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || config.images.remote !== true
    || hasQueueBindings(config)
    || hasDevelopmentQueueVariables(config)
  ) {
    throw new Error(
      'Generated Cloudflare Workshop development configuration is invalid',
    );
  }
  assertScriptReviewSandbox(config);
  await assertCloudflareArtifactFiles(projectRoot, config);
  return config;
}

/**
 * Wrangler never inherits containers, so each environment must declare its
 * own Script Review Sandbox application; otherwise analysis loses its tools.
 */
function assertScriptReviewSandbox(config: GeneratedWranglerConfig): void {
  const sandbox = config.containers?.find(({ class_name }) => class_name === SCRIPT_REVIEW_SANDBOX_CLASS);
  if (sandbox?.name !== `${config.name}-script-review-sandbox` || sandbox.images === undefined) {
    throw new Error('Generated Cloudflare Workshop configuration lacks its Script Review Sandbox container');
  }
}

/**
 * Wrangler never inherits the AI binding either, so each deployed environment
 * must declare its own; otherwise every attempt's classification is
 * unavailable. Local development opts in.
 */
function assertScriptReviewClassifier(config: GeneratedWranglerConfig): void {
  if (config.ai?.binding !== 'AI') {
    throw new Error('Generated Cloudflare Workshop configuration lacks its Script Review classifier binding');
  }
}

async function readCloudflareArtifactConfig(
  projectRoot: string,
): Promise<GeneratedWranglerConfig> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(
      await readFile(generatedWranglerConfigPath(projectRoot), 'utf8'),
    ) as unknown;
  } catch (error) {
    throw new Error(
      'Cloudflare Workshop deployment artifact is unavailable',
      { cause: error },
    );
  }
  const parsed = generatedWranglerConfigSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error('Generated Cloudflare Workshop configuration is invalid');
  }
  return parsed.data;
}

async function assertCloudflareArtifactFiles(
  projectRoot: string,
  config: GeneratedWranglerConfig,
): Promise<void> {
  const distRoot = resolve(projectRoot, 'dist');
  const serverRoot = resolve(distRoot, 'server');
  const mainPath = assertArtifactPath(
    serverRoot,
    serverRoot,
    config.main,
    'main',
  );
  const assetsPath = assertArtifactPath(
    serverRoot,
    distRoot,
    config.assets.directory,
    'assets',
  );
  // Dockerfile images build from App sources, outside the build output; a pinned image has no files.
  const imagePaths = (config.containers ?? []).flatMap(({ images }) => Object.values(images ?? {}).flatMap((image) => (
    isDockerfileContainerImage(image)
      ? [
          assertArtifactPath(serverRoot, projectRoot, image.dockerfile, 'container Dockerfile'),
          ...(image.build_context === undefined
            ? []
            : [assertArtifactPath(serverRoot, projectRoot, image.build_context, 'container build context')]),
        ]
      : []
  )));
  try {
    await Promise.all([
      access(mainPath, constants.R_OK),
      access(assetsPath, constants.R_OK),
      ...imagePaths.map((path) => access(path, constants.R_OK)),
    ]);
  } catch (error) {
    throw new Error(
      'Cloudflare Workshop artifact files are unavailable',
      { cause: error },
    );
  }
}

function wranglerEnvironment(
  context: WorkshopDeploymentContext,
  input: CloudflareDeploymentInput,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...context.environment };
  for (const name of Object.keys(environment).filter(isCloudflareVariable)) {
    environment[name] = '';
  }
  environment.CLOUDFLARE_ACCOUNT_ID = input.accountId;
  if (input.apiToken) environment.CLOUDFLARE_API_TOKEN = input.apiToken;
  environment.CLOUDFLARE_INCLUDE_PROCESS_ENV = 'false';
  environment.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'false';
  environment.WRANGLER_LOG = 'error';
  environment.WRANGLER_LOG_PATH = join(tmpdir(), 'daoyuan-wrangler-logs');
  return environment;
}

async function runCloudflareWorkspaceBuild(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  input: CloudflareDeploymentInput,
): Promise<void> {
  await context.runCommand(
    resolve(context.monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'build', '--filter=@daoyuan/workshop...'],
    {
      cwd: context.monorepoRoot,
      environment: await isolatedCloudflareBuildEnvironment(
        context.projectRoot,
        context.environment,
        target,
        input,
      ),
    },
  );
}

// The builder removes this manifest before compilation and writes it last.
async function candidateBuild(projectRoot: string) {
  const file = await stat(artifactManifestPath(projectRoot), { bigint: true });
  return `${file.ino}:${file.mtimeNs}`;
}

async function checkRegistry(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  variables: Readonly<Record<string, string | undefined>>,
  uploadedBuild?: string,
) {
  const config = readCloudflareBrowserBuildConfiguration(variables);
  const environment = {
    ...context.environment,
    DAOYUAN_ENVIRONMENT: target,
    PUBLIC_SITE_ORIGIN: variables.PUBLIC_SITE_ORIGIN,
    NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY: config.publicKeyRegistryJson,
    NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL: config.contentBaseUrl,
  };
  let build = await candidateBuild(context.projectRoot);
  for (;;) {
    if (uploadedBuild && uploadedBuild !== build) throw new Error('Workshop build changed after version upload');
    await context.runCommand(process.execPath, ['dist/registry-gate.mjs', target], {
      cwd: context.projectRoot, environment,
    });
    const current = await candidateBuild(context.projectRoot);
    if (current === build) return;
    await assertWorkshopDeploymentManifest(artifactManifestPath(context.projectRoot), 'cloudflare', target,
      config.buildConfigurationSha256);
    build = current;
  }
}

async function publishCloudflareArtifact(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  dryRun: boolean,
): Promise<void> {
  const input = await readCloudflareDeploymentInput(
    context.projectRoot,
    target,
    context.environment,
  );
  const buildConfigurationSha256 = cloudflareBrowserBuildConfigurationSha256(
    input.runtimeVariables,
  );
  await assertWorkshopDeploymentManifest(
    artifactManifestPath(context.projectRoot),
    'cloudflare',
    target,
    buildConfigurationSha256,
  );
  const generatedConfig = await assertCloudflareDeploymentArtifact(
    context.projectRoot,
    target,
    input.flagshipAppId,
  );
  await assertCloudflareBrowserBuildArtifact(
    context.projectRoot,
    input.runtimeVariables,
  );

  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-cloudflare-'),
  );
  const configPath = join(temporaryDirectory, 'wrangler.json');
  await writeFile(
    configPath,
    `${JSON.stringify(materializeCloudflareDeploymentConfig(
      context.projectRoot,
      generatedConfig,
      input,
    ), null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );

  const environment = wranglerEnvironment(context, input);
  const wrangler = resolve(context.projectRoot, 'node_modules/.bin/wrangler');
  const runWrangler = (args: readonly string[], env = environment) => (
    context.runCommand(wrangler, args, { cwd: context.projectRoot, environment: env })
  );
  try {
    await runCloudflareDeploymentWithRegistryHook(
      !dryRun,
      () => prepareWorkshopRegistryDeploymentHook({
        accountId: input.accountId,
        apiToken: input.apiToken,
        target,
      }),
      async () => {
        if (!dryRun) {
          await runWrangler(['whoami', '--json', '--account', input.accountId]);
        }
        if (target === 'production') {
          if (!dryRun) await checkRegistry({ ...context, environment }, target, input.runtimeVariables);
          await runWrangler(cloudflareDirectDeployArguments(context.projectRoot, configPath, dryRun));
          return;
        }

        const configArgs = ['--config', configPath, '--cwd', context.projectRoot];
        const dryRunArgs = dryRun ? ['--dry-run'] : [];
        const uploadedBuild = dryRun ? undefined : await candidateBuild(context.projectRoot);
        const uploadOutput = join(temporaryDirectory, 'version-upload.jsonl');
        await runWrangler(
          ['versions', 'upload', ...configArgs, '--tag', workshopCloudflareDatabaseCompatibilityTag, ...dryRunArgs],
          { ...environment, WRANGLER_OUTPUT_FILE_PATH: uploadOutput },
        );

        if (!dryRun) {
          const version = uploadedPreviewVersion(await readFile(uploadOutput, 'utf8'), generatedConfig.name);
          console.log(`Uploaded Workshop Preview version ${version}. Promoting to 100% traffic.`);
          await checkRegistry({ ...context, environment }, target, input.runtimeVariables, uploadedBuild);
          await runWrangler(['versions', 'deploy', `${version}@100%`, '--yes', ...configArgs]);
          console.log(`Workshop Preview version ${version} promoted. Applying triggers.`);
        }
        await runWrangler(['triggers', 'deploy', ...configArgs, ...dryRunArgs]);
      },
    );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export async function publishCloudflareWorkersBuildArtifact(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  action: 'deploy' | 'upload',
): Promise<void> {
  const buildConfigurationSha256 = cloudflareBrowserBuildConfigurationSha256(
    context.environment,
  );
  await assertWorkshopDeploymentManifest(
    artifactManifestPath(context.projectRoot),
    'cloudflare',
    target,
    buildConfigurationSha256,
  );
  await assertCloudflareDeploymentArtifact(
    context.projectRoot,
    target,
    context.environment.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID,
  );
  await assertCloudflareBrowserBuildArtifact(
    context.projectRoot,
    context.environment,
  );
  const sentryConfiguration = await readSentryUploadConfiguration(
    context.monorepoRoot, target, context.environment,
  );
  const build = await readSentryBuildMetadata(context.projectRoot);
  await uploadSentrySourceMaps(
    join(context.projectRoot, '.sentry-sourcemaps'),
    sentryConfiguration,
  );
  const output = await captureWranglerOutput(context.environment, context.projectRoot);
  try {
    await runCloudflareDeploymentWithRegistryHook(
      action === 'deploy',
      () => prepareWorkshopRegistryDeploymentHook({
        accountId: context.environment.CLOUDFLARE_ACCOUNT_ID ?? '',
        apiToken: context.environment.CLOUDFLARE_API_TOKEN,
        target,
      }),
      async () => {
        if (action === 'deploy') await checkRegistry(context, target, context.environment);
        await context.runCommand(
          resolve(context.projectRoot, 'node_modules/.bin/wrangler'),
          cloudflareWorkersDeployArguments(context.projectRoot, action),
          {
            cwd: context.projectRoot,
            environment: Object.assign({ ...context.environment }, {
              CLOUDFLARE_ENV: '',
              CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
              CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
              WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
              ...(action === 'deploy' ? output.environment : {}),
            }),
          },
        );
      },
      async () => {
        try {
          const version = parseCloudflareDeployedVersion(await output.read());
          await recordSentryRelease(sentryConfiguration, version, target, { commit: build.commit });
          if (build.browserEnabled) {
            // A compilation cache hit reuses BUILD_ID, so the release may already name the commit that compiled it.
            await recordSentryRelease(sentryConfiguration, build.browserRelease, target, {
              commit: build.commit,
              keepExistingCommits: true,
            });
          }
        } catch (cause) {
          throw new Error('Worker was deployed, but Sentry release tracking failed', { cause });
        }
      },
    );
  } finally {
    await output.dispose();
  }
}

// Keep full source context in Sentry, but stay below Workers' 15 MiB compressed map limit.
async function omitEmbeddedWorkerSources(serverRoot: string): Promise<void> {
  for (const entry of await readdir(serverRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.map')) continue;
    const path = join(entry.parentPath, entry.name);
    const map = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    delete map.sourcesContent;
    await writeFile(path, JSON.stringify(map));
  }
}

export const cloudflareDeploymentProvider: WorkshopDeploymentProvider =
  Object.freeze({
    async build(context, target) {
      const manifest = artifactManifestPath(context.projectRoot);
      await rm(manifest, { force: true });
      const isolatedEnvironment = target === null
        ? await localCloudflareBuildEnvironment(
          context.projectRoot,
          context.environment,
        )
        : await isolatedCloudflareBuildEnvironment(
          context.projectRoot,
          context.environment,
          target,
        );
      const environment = withoutBuildCacheCredentials(isolatedEnvironment);
      if (environment[SENTRY_SOURCE_MAPS_ENV] === 'true') {
        await rm(join(context.projectRoot, '.sentry-sourcemaps'), { recursive: true, force: true });
      }
      const sourceRevision = environment[SENTRY_SOURCE_MAPS_ENV] === 'true'
        ? readSentrySourceRevision(context.monorepoRoot) : null;

      await context.runCommand(
        resolve(context.monorepoRoot, 'node_modules/.bin/tsx'),
        [resolve(
          context.projectRoot,
          'tooling/build/prepare-cloudflare-source.ts',
        )],
        { cwd: context.projectRoot, environment },
      );
      if (environment.WORKERS_CI === '1' && target !== null) {
        // Both targets compile under one filtered task; workersBuildCache alone admits remote access.
        // Cache raw compilation; validation, source maps and commit metadata below run on every hit.
        const cache = workersBuildCache(isolatedEnvironment);
        await context.runCommand(
          resolve(context.monorepoRoot, 'node_modules/.bin/turbo'),
          ['run', 'build:cloudflare:compile', '--filter=@daoyuan/workshop',
            ...cache.arguments],
          {
            cwd: context.monorepoRoot,
            environment: cache.environment,
          },
        );
      } else {
        await context.runCommand(
          resolve(context.projectRoot, 'node_modules/.bin/vinext'),
          ['build'],
          { cwd: context.projectRoot, environment },
        );
      }

      if (target === null) {
        await assertCloudflareDevelopmentArtifact(context.projectRoot);
        return;
      }
      await assertCloudflareDeploymentArtifact(
        context.projectRoot,
        target,
        environment.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID,
      );
      await assertCloudflareBrowserBuildArtifact(
        context.projectRoot,
        environment,
      );
      if (environment[SENTRY_SOURCE_MAPS_ENV] === 'true') {
        await prepareSentrySourceMaps(
          join(context.projectRoot, 'dist/client'),
          join(context.projectRoot, '.sentry-sourcemaps/client'),
        );
        await prepareSentrySourceMaps(
          join(context.projectRoot, 'dist/server'),
          join(context.projectRoot, '.sentry-sourcemaps/server'),
          { retainSourceMaps: true },
        );
        await writeSentryBuildMetadata(context.projectRoot, sourceRevision, readEnabledSentryDsn(
          environment.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
          environment.NEXT_PUBLIC_SENTRY_DSN,
        ) !== null);
      }
      await omitEmbeddedWorkerSources(join(context.projectRoot, 'dist/server'));
      // Keep the proof code and Card Data with the Worker even when publish
      // runs later from another checkout.
      await bundle({
        absWorkingDir: context.projectRoot,
        entryPoints: ['tooling/build/registry-gate.ts'],
        outfile: 'dist/registry-gate.mjs',
        bundle: true, platform: 'node', format: 'esm', conditions: ['react-server'],
        mainFields: ['module', 'main'],
        banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
      });
      await writeWorkshopDeploymentManifest(
        manifest,
        'cloudflare',
        target,
        cloudflareBrowserBuildConfigurationSha256(environment),
      );
    },

    async prepare(context, target) {
      const input = await readCloudflareDeploymentInput(
        context.projectRoot,
        target,
        context.environment,
      );
      await runCloudflareWorkspaceBuild(context, target, input);
      await assertWorkshopDeploymentManifest(
        artifactManifestPath(context.projectRoot),
        'cloudflare',
        target,
        cloudflareBrowserBuildConfigurationSha256(input.runtimeVariables),
      );
      await assertCloudflareBrowserBuildArtifact(
        context.projectRoot,
        input.runtimeVariables,
      );
    },

    async publish(context, target, options) {
      await publishCloudflareArtifact(context, target, options.dryRun);
    },
  });
