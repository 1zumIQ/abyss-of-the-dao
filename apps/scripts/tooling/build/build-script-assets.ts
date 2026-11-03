import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareSentrySourceMaps, SENTRY_SOURCE_MAPS_ENV } from '@daoyuan/cli/sentry';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  type ConcreteVersionKey,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import {
  buildTermIndex,
  encodeTermIndex,
  type TermRecord,
} from '@daoyuan/content/terms/index';
import {
  readTermSummaryFile,
  termSummaryOutputPath,
  validateTermSummaryFile,
} from '@daoyuan/data/term-summaries';
import {
  datasetCharacterCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
} from '@daoyuan/data/artifacts';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import { catalogDataPackageRoot } from '@daoyuan/data/paths';
import { loadScriptsToolingEnv, scriptsToolingEnvMode } from '../env/load-env';
import {
  createScriptReleaseManifest,
  serializeScriptReleaseManifest,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from '../release/script-release-manifest';
import { assertTermWidgetLoaderVariant } from './script-loader-variant';

export {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  SCRIPT_CHANNELS,
  createScriptReleaseManifest,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from '../release/script-release-manifest';

const LOCAL_WORKSHOP_BUILD_ID = '__daoyuan_workshop_local_build_identity__';

export const WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV =
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY';

const projectRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

const DEFAULT_SCRIPT_ASSET_ORIGIN = 'http://127.0.0.1:3002';
const DEFAULT_SCRIPT_APP_ORIGIN = 'http://127.0.0.1:3000';
export const DEFAULT_SCRIPT_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PROD_APP_ORIGIN = 'https://daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN = 'https://preview.daoyuan.mayuworld.com';
const DEFAULT_SCRIPT_PROD_ZONE_ORIGIN = 'https://scripts.daoyuan.mayuworld.com';
const DEFAULT_SCRIPT_PREVIEW_ZONE_ORIGIN = 'https://preview.scripts.daoyuan.mayuworld.com';
type BuildEnvironment = Readonly<Record<string, string | undefined>>;

export type BuildScriptAssetsOptions = {
  outputRoot?: string;
  datasetRoot?: string;
  summaryRoot?: string;
  channel?: ScriptChannel;
  releaseId?: string;
  gitSha?: string;
  canonicalOrigin?: string;
  assetOrigin?: string;
  appOrigin?: string;
  now?: () => Date;
  bundleWidget?: boolean;
  dymodPublicKeyRegistry?: unknown;
  sentryDsn?: string | null;
  sourceMaps?: boolean;
  /** Build configuration source; defaults to `process.env` for the legacy script. */
  environment?: BuildEnvironment;
  bundleBuilder?: (options: {
    entryPoints: string[];
    outfile: string;
    external?: string[];
    absWorkingDir: string;
    bundle: boolean;
    define?: Record<string, string>;
    format: 'esm';
    target: string;
    sourcemap: boolean | 'external';
    minify: boolean;
  }) => Promise<unknown>;
};

export function getScriptOutputPaths(outputRoot = projectRoot, channel: ScriptChannel = 'prod') {
  const scriptRoot = path.join(outputRoot, 'public', 'scripts');
  const channelRoot = path.join(scriptRoot, channel, 'latest');
  return {
    scriptRoot,
    channelRoot,
    sourceMapRoot: path.join(outputRoot, '.sentry-sourcemaps', channel),
    termIndexDir: path.join(channelRoot, 'term-index'),
    loaderBundle: path.join(channelRoot, 'daoyuan-term-widget.js'),
    loaderMinBundle: path.join(channelRoot, 'daoyuan-term-widget.min.js'),
    runtimeBundle: path.join(channelRoot, 'daoyuan-term-widget.runtime.js'),
    runtimeMinBundle: path.join(channelRoot, 'daoyuan-term-widget.runtime.min.js'),
    applauseBundle: path.join(channelRoot, 'daoyuan-applause.js'),
    applauseMinBundle: path.join(channelRoot, 'daoyuan-applause.min.js'),
    workshopBundle: path.join(channelRoot, 'daoyuan-workshop.js'),
    workshopMinBundle: path.join(channelRoot, 'daoyuan-workshop.min.js'),
    workshopControllerBundle: path.join(
      channelRoot,
      'daoyuan-workshop-controller.js',
    ),
    workshopControllerMinBundle: path.join(
      channelRoot,
      'daoyuan-workshop-controller.min.js',
    ),
    workshopSentryBundle: path.join(channelRoot, 'daoyuan-workshop-sentry.js'),
    manifest: path.join(channelRoot, 'manifest.json'),
  };
}

export async function buildScriptAssets(options: BuildScriptAssetsOptions = {}): Promise<ScriptReleaseManifest> {
  const outputRoot = options.outputRoot ?? projectRoot;
  const datasetRoot = options.datasetRoot ?? catalogDataPackageRoot;
  const summaryRoot = options.summaryRoot ?? catalogDataPackageRoot;
  const channel = options.channel ?? 'prod';
  const env = options.environment ?? process.env;
  const canonicalOrigin = normalizeOrigin(options.canonicalOrigin
    ?? configuredOrigin(env.NEXT_PUBLIC_CANONICAL_ORIGIN)
    ?? defaultCanonicalOriginForBuild(env));
  const assetOrigin = normalizeOrigin(options.assetOrigin
    ?? configuredOrigin(env.NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN)
    ?? defaultAssetOriginForBuild(env));
  const appOrigin = normalizeOrigin(options.appOrigin
    ?? configuredOrigin(env.NEXT_PUBLIC_SCRIPT_APP_ORIGIN)
    ?? defaultAppOriginForBuild(env));
  const generatedAtByVersion = Object.fromEntries(
    PUBLISHED_VERSION_KEYS.map((version) => [version, readGeneratedAt(version, datasetRoot)]),
  ) as Record<VersionKey, string>;
  const generatedAt = options.now
    ? options.now().toISOString()
    : new Date(Math.max(
      ...PUBLISHED_VERSION_KEYS.map((version) => Date.parse(generatedAtByVersion[version])),
    )).toISOString();
  const releaseId = options.releaseId ?? 'local';
  const sourceMaps = options.sourceMaps ?? env[SENTRY_SOURCE_MAPS_ENV] === 'true';
  if (sourceMaps && releaseId === 'local') {
    throw new Error('Sentry source maps require a versioned Scripts release');
  }
  const gitSha = options.gitSha ?? 'local';
  const workshopDefinitions = options.bundleWidget === false
    ? undefined
    : workshopBuildDefinitions(
        channel,
        releaseId,
        appOrigin,
        readWorkshopDymodPublicKeyRegistry(
          channel,
          releaseId,
          options.dymodPublicKeyRegistry,
          env,
        ),
      );
  const workshopControllerDefinitions = workshopDefinitions === undefined
    ? undefined
    : {
        ...workshopDefinitions,
        __DAOYUAN_WORKSHOP_SENTRY_DSN__: JSON.stringify(
          options.sentryDsn === undefined
            ? env.NEXT_PUBLIC_SENTRY_DSN ?? null
            : options.sentryDsn,
        ),
      };
  const paths = getScriptOutputPaths(outputRoot, channel);
  const termIndexes: Array<{ version: VersionKey; serializedIndex: string }> = [];

  for (const version of PUBLISHED_VERSION_KEYS) {
    const characters = readCharacters(version, datasetRoot);
    const loreEntries = readLoreEntries(version, datasetRoot);
    const baseInput = {
      version,
      generatedAt: generatedAtByVersion[version],
      canonicalOrigin,
      assetOrigin,
      appOrigin,
      characters,
      loreEntries,
    };
    const baseIndex = buildTermIndex(baseInput);
    const summariesById = readStrictTermSummaries({
      version,
      summaryRoot,
      records: baseIndex.records,
      characters,
      loreEntries,
    });
    const index = buildTermIndex({
      ...baseInput,
      summariesById,
    });
    termIndexes.push({
      version,
      serializedIndex: `${JSON.stringify(encodeTermIndex(index), null, 2)}\n`,
    });
  }

  fs.rmSync(paths.channelRoot, { recursive: true, force: true });
  fs.mkdirSync(paths.termIndexDir, { recursive: true });
  if (sourceMaps) {
    fs.rmSync(paths.sourceMapRoot, { recursive: true, force: true });
    fs.mkdirSync(paths.sourceMapRoot, { recursive: true });
  }

  for (const { version, serializedIndex } of termIndexes) {
    fs.writeFileSync(path.join(paths.termIndexDir, `${version}.json`), serializedIndex);

    if (version === TERM_INDEX_LATEST_VERSION_KEY) {
      fs.writeFileSync(path.join(paths.termIndexDir, 'latest.json'), serializedIndex);
    }
  }

  if (options.bundleWidget !== false) {
    const build = options.bundleBuilder ?? (await import('esbuild')).build;
    const loaderEntryPoint = channel === 'preview'
      ? 'src/entrypoints/term-widget-preview-loader.ts'
      : 'src/entrypoints/term-widget-loader.ts';
    const bundles = [
      ['src/entrypoints/term-widget-runtime.ts', paths.runtimeBundle, false, undefined],
      ['src/entrypoints/term-widget-runtime.ts', paths.runtimeMinBundle, true, undefined],
      [loaderEntryPoint, paths.loaderBundle, false, undefined],
      [loaderEntryPoint, paths.loaderMinBundle, true, undefined],
      ['src/entrypoints/applause-widget.ts', paths.applauseBundle, false, undefined],
      ['src/entrypoints/applause-widget.ts', paths.applauseMinBundle, true, undefined],
      [
        'src/entrypoints/workshop-bootstrap.ts',
        paths.workshopBundle,
        false,
        workshopDefinitions,
      ],
      [
        'src/entrypoints/workshop-bootstrap.ts',
        paths.workshopMinBundle,
        true,
        workshopDefinitions,
      ],
    ] as const;
    for (const [entryPoint, outfile, minify, define] of bundles) {
      await buildWidgetBundle(build, entryPoint, outfile, minify, define,
        entryPoint === 'src/entrypoints/workshop-bootstrap.ts'
          ? ['./daoyuan-workshop-sentry.js'] : undefined,
        sourceMaps ? paths.sourceMapRoot : undefined);
    }
    for (const [controllerFile, minify] of [
      [paths.workshopControllerBundle, false],
      [paths.workshopControllerMinBundle, true],
    ] as const) {
      await buildWidgetBundle(build, 'src/entrypoints/workshop-controller.ts',
        controllerFile, minify, workshopControllerDefinitions,
        ['./daoyuan-workshop-sentry.js'], sourceMaps ? paths.sourceMapRoot : undefined);
    }
    await buildWidgetBundle(build,
      'src/entrypoints/workshop-sentry.ts',
      paths.workshopSentryBundle, true, undefined, undefined,
      sourceMaps ? paths.sourceMapRoot : undefined);
    if (sourceMaps) await prepareSentrySourceMaps(paths.channelRoot, paths.sourceMapRoot);
    if (releaseId === 'local') {
      // A mutable local/test-zone release label cannot identify evaluated code.
      // Include both Workshop entrypoints and the deferred SDK in the local
      // build identity before substituting that identity into the entrypoints.
      // This avoids a circular hash of the final files containing their own ID.
      const files = [paths.workshopBundle, paths.workshopMinBundle,
        paths.workshopControllerBundle, paths.workshopControllerMinBundle];
      const sources = files.map((file) => fs.readFileSync(file, 'utf8'));
      const sentrySource = fs.readFileSync(paths.workshopSentryBundle, 'utf8');
      const hash = createHash('sha256').update('daoyuan-workshop-local-build-v1\0');
      for (const source of [...sources, sentrySource]) {
        hash.update(String(Buffer.byteLength(source))).update(':').update(source);
      }
      const buildId = hash.digest('hex');
      files.forEach((file, index) => fs.writeFileSync(file, sources[index]!.replaceAll(LOCAL_WORKSHOP_BUILD_ID, buildId)));
    }
    assertTermWidgetLoaderVariant(channel, [
      {
        relativePath: path.basename(paths.loaderBundle),
        bytes: fs.readFileSync(paths.loaderBundle),
      },
      {
        relativePath: path.basename(paths.loaderMinBundle),
        bytes: fs.readFileSync(paths.loaderMinBundle),
      },
    ]);
  }

  const manifest = createScriptReleaseManifest({
    channel,
    releaseId,
    gitSha,
    generatedAt,
    assetOrigin,
    appOrigin,
  });
  fs.writeFileSync(paths.manifest, serializeScriptReleaseManifest(manifest));
  return manifest;
}

async function buildWidgetBundle(
  build: NonNullable<BuildScriptAssetsOptions['bundleBuilder']>,
  entryPoint: string,
  outfile: string,
  minify: boolean,
  define?: Record<string, string>,
  external?: string[],
  sourceMapDirectory?: string,
): Promise<void> {
  await build({
    entryPoints: [path.join(projectRoot, entryPoint)],
    outfile: sourceMapDirectory === undefined ? outfile : path.join(sourceMapDirectory, path.basename(outfile)),
    absWorkingDir: projectRoot,
    bundle: true,
    define,
    external,
    format: 'esm',
    target: 'es2022',
    sourcemap: sourceMapDirectory === undefined ? false : 'external',
    minify,
  });
}

function workshopBuildDefinitions(
  channel: ScriptChannel,
  releaseId: string,
  workshopOrigin: string,
  publicKeyRegistry: unknown,
): Record<string, string> {
  return {
    __DAOYUAN_WORKSHOP_APP_ORIGIN__: JSON.stringify(workshopOrigin),
    __DAOYUAN_WORKSHOP_CHANNEL__: JSON.stringify(channel),
    __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__:
      JSON.stringify(publicKeyRegistry),
    __DAOYUAN_WORKSHOP_RELEASE_ID__: JSON.stringify(releaseId),
    __DAOYUAN_WORKSHOP_BUILD_ID__: releaseId === 'local'
      ? JSON.stringify(LOCAL_WORKSHOP_BUILD_ID) : 'undefined',
  };
}

function readWorkshopDymodPublicKeyRegistry(
  channel: ScriptChannel,
  releaseId: string,
  configured: unknown,
  env: BuildEnvironment,
): unknown {
  if (configured === null) {
    if (releaseId === 'local') return null;
    throw new Error(
      'Workshop controller public key registry cannot be disabled for release builds',
    );
  }

  let input: unknown = configured;
  if (input === undefined) {
    const raw = env[WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV];
    if (raw !== undefined && raw !== '') {
      try {
        input = JSON.parse(raw) as unknown;
      } catch {
        throw new Error(
          'Workshop controller public key registry is invalid',
        );
      }
    }
  }
  if (input === undefined) {
    if (releaseId === 'local') return null;
    throw new Error(
      'Workshop controller public key registry is required for release builds',
    );
  }
  const parsed = workshopDymodPublicKeyRegistryEnvelopeSchemaV1.safeParse(
    input,
  );
  const expectedTrustDomain = channel === 'prod'
    ? 'production'
    : 'preview';
  if (!parsed.success) {
    throw new Error(
      'Workshop controller public key registry does not match its schema',
    );
  }
  if (parsed.data.data.trustDomain !== expectedTrustDomain) {
    throw new Error(
      `Workshop controller ${channel} channel requires the ${expectedTrustDomain} trust domain`,
    );
  }
  return parsed.data;
}

function readGeneratedAt(version: VersionKey, datasetRoot: string): string {
  const characterIndex = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'index.json'),
    version,
    datasetIndexCodec,
  );
  const loreIndex = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'lore', 'index.json'),
    version,
    datasetLoreIndexCodec,
  );
  return new Date(Math.max(Date.parse(characterIndex.generatedAt), Date.parse(loreIndex.generatedAt))).toISOString();
}

function readStrictTermSummaries({
  version,
  summaryRoot,
  records,
  characters,
  loreEntries,
}: {
  version: VersionKey;
  summaryRoot: string;
  records: readonly TermRecord[];
  characters: readonly CharacterRecord[];
  loreEntries: readonly LoreRecord[];
}): Record<string, string> {
  const pathname = termSummaryOutputPath(summaryRoot, version);
  if (!fs.existsSync(pathname)) {
    throw new Error(`missing term summary file: ${version} ${pathname}`);
  }
  const file = readTermSummaryFile(pathname);
  return validateTermSummaryFile({
    version,
    file,
    records,
    characters,
    loreEntries,
  });
}

function readCharacters(version: VersionKey, datasetRoot: string): CharacterRecord[] {
  const index = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'index.json'),
    version,
    datasetIndexCodec,
  );
  return index.characters.map((entry) => (
    readVersionedArtifact(
      datasetPath(datasetRoot, version, 'characters', `${entry.id}.json`),
      version,
      datasetCharacterCodec,
    ).character
  ));
}

function readLoreEntries(version: VersionKey, datasetRoot: string): LoreRecord[] {
  const index = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'lore', 'index.json'),
    version,
    datasetLoreIndexCodec,
  );
  return index.entries.map((entry) => (
    readVersionedArtifact(
      datasetPath(datasetRoot, version, 'lore', `${entry.id}.json`),
      version,
      datasetLoreFileCodec,
    ).entry
  ));
}

function datasetPath(datasetRoot: string, version: VersionKey, ...segments: string[]): string {
  return path.join(datasetRoot, 'generated', 'catalog', version, ...segments);
}

function readVersionedArtifact<Data extends { sourceVersion: ConcreteVersionKey }>(
  pathname: string,
  expectedVersion: VersionKey,
  codec: VersionedEnvelopeDecoder<Data>,
): Data {
  let decoded: { data: Data };
  try {
    decoded = codec.decode(JSON.parse(fs.readFileSync(pathname, 'utf8')));
  } catch (error) {
    throw new Error(`Failed to decode catalog artifact: ${pathname}`, { cause: error });
  }
  if (decoded.data.sourceVersion !== expectedVersion) {
    throw new Error(
      `Catalog artifact version mismatch: expected ${expectedVersion}, received ${decoded.data.sourceVersion} (${pathname})`,
    );
  }
  return decoded.data;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function defaultAssetOriginForBuild(env: BuildEnvironment): string {
  if (env.VERCEL_ENV === 'production') return DEFAULT_SCRIPT_PROD_ZONE_ORIGIN;
  if (env.VERCEL_ENV === 'preview') return DEFAULT_SCRIPT_PREVIEW_ZONE_ORIGIN;
  return DEFAULT_SCRIPT_ASSET_ORIGIN;
}

function defaultCanonicalOriginForBuild(env: BuildEnvironment): string {
  if (env.VERCEL_ENV === 'production') return DEFAULT_SCRIPT_PROD_APP_ORIGIN;
  if (env.VERCEL_ENV === 'preview') return DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN;
  return DEFAULT_SCRIPT_APP_ORIGIN;
}

function defaultAppOriginForBuild(env: BuildEnvironment): string {
  const configured = configuredOrigin(env.NEXT_PUBLIC_SITE_URL);
  if (configured) {
    return configured;
  }
  if (env.VERCEL_ENV === 'production') {
    return DEFAULT_SCRIPT_PROD_APP_ORIGIN;
  }
  if (env.VERCEL_ENV === 'preview') {
    return DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN;
  }

  return configuredOrigin(env.VERCEL_BRANCH_URL) ?? DEFAULT_SCRIPT_APP_ORIGIN;
}

function configuredOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  return normalizeOrigin(trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`);
}

function parseArgs(argv: string[]): BuildScriptAssetsOptions {
  const args: BuildScriptAssetsOptions = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--channel') {
      args.channel = parseChannel(argv[++index]);
    } else if (arg.startsWith('--channel=')) {
      args.channel = parseChannel(arg.slice('--channel='.length));
    } else if (arg === '--canonical-origin') {
      args.canonicalOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--canonical-origin=')) {
      args.canonicalOrigin = arg.slice('--canonical-origin='.length);
    } else if (arg === '--asset-origin') {
      args.assetOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--asset-origin=')) {
      args.assetOrigin = arg.slice('--asset-origin='.length);
    } else if (arg === '--app-origin') {
      args.appOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--app-origin=')) {
      args.appOrigin = arg.slice('--app-origin='.length);
    } else if (arg === '--release-id') {
      args.releaseId = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--release-id=')) {
      args.releaseId = arg.slice('--release-id='.length);
    } else if (arg === '--git-sha') {
      args.gitSha = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--git-sha=')) {
      args.gitSha = arg.slice('--git-sha='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function parseChannel(value: string | undefined): ScriptChannel {
  if (value === 'prod' || value === 'preview') {
    return value;
  }
  throw new Error(`Invalid channel: ${value ?? ''}`);
}

function requireValue(flag: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function printHelp(): void {
  console.log(`Usage:
  pnpm build:script [--channel prod|preview] [--canonical-origin URL] [--asset-origin URL] [--app-origin URL]
`);
}

function main(argv: string[]): void {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }
  const options = parseArgs(argv);
  loadScriptsToolingEnv(scriptsToolingEnvMode(options.channel ?? 'prod'));
  buildScriptAssets(options).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
