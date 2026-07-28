import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  type ConcreteVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/catalog/embed/protocol';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import {
  buildTermIndex,
  encodeTermIndex,
  type TermRecord,
} from '@daoyuan/catalog/terms/index';
import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_GENERATED_BY_BASELINE,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
  diagnoseTermSummary,
  readTermSummaryFile,
  termSummaryOutputPath,
  termSummarySourceHash,
  type SourceRecord,
  type TermSummaryFile,
  type TermSummaryGeneratedBy,
} from '@daoyuan/catalog-data/term-summaries';
import {
  datasetCharacterCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
} from '@daoyuan/catalog-data/artifacts';
import { TERM_SUMMARY_PROMPT_VERSION } from '@daoyuan/catalog-data/term-summary-prompt';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import { catalogDataPackageRoot } from '@daoyuan/catalog-data/paths';
import { loadScriptsToolingEnv } from './load-env';
import {
  createScriptReleaseManifest,
  serializeScriptReleaseManifest,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from './script-release-manifest';
import { assertTermWidgetLoaderVariant } from './script-loader-variant';

export {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  SCRIPT_CHANNELS,
  createScriptReleaseManifest,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from './script-release-manifest';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export const DEFAULT_SCRIPT_ASSET_ORIGIN = 'http://127.0.0.1:3002';
export const DEFAULT_SCRIPT_APP_ORIGIN = 'http://127.0.0.1:3000';
export const DEFAULT_SCRIPT_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PROD_APP_ORIGIN = 'https://daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN = 'https://preview.daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PROD_ZONE_ORIGIN = 'https://scripts.daoyuan.mayuworld.com';
export const DEFAULT_SCRIPT_PREVIEW_ZONE_ORIGIN = 'https://preview.scripts.daoyuan.mayuworld.com';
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
  allowBaselineTermSummaries?: boolean;
  dymodPublicKeyRegistry?: unknown;
  bundleBuilder?: (options: {
    entryPoints: string[];
    outfile: string;
    absWorkingDir: string;
    bundle: boolean;
    define?: Record<string, string>;
    format: 'esm';
    target: string;
    sourcemap: boolean;
    minify: boolean;
  }) => Promise<unknown>;
};

export function getScriptOutputPaths(outputRoot = projectRoot, channel: ScriptChannel = 'prod') {
  const scriptRoot = path.join(outputRoot, 'public', 'scripts');
  const channelRoot = path.join(scriptRoot, channel, 'latest');
  return {
    scriptRoot,
    channelRoot,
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
    manifest: path.join(channelRoot, 'manifest.json'),
  };
}

export async function buildScriptAssets(options: BuildScriptAssetsOptions = {}): Promise<ScriptReleaseManifest> {
  const outputRoot = options.outputRoot ?? projectRoot;
  const datasetRoot = options.datasetRoot ?? catalogDataPackageRoot;
  const summaryRoot = options.summaryRoot ?? catalogDataPackageRoot;
  const allowBaselineTermSummaries = options.allowBaselineTermSummaries === true;
  if (allowBaselineTermSummaries) {
    console.warn('[build:script] warning: --allow-baseline-term-summaries is temporary and not release-safe.');
  }
  const channel = options.channel ?? 'prod';
  const canonicalOrigin = normalizeOrigin(options.canonicalOrigin
    ?? configuredOrigin(process.env.NEXT_PUBLIC_CANONICAL_ORIGIN)
    ?? defaultCanonicalOriginForBuild());
  const assetOrigin = normalizeOrigin(options.assetOrigin
    ?? configuredOrigin(process.env.NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN)
    ?? defaultAssetOriginForBuild());
  const appOrigin = normalizeOrigin(options.appOrigin
    ?? configuredOrigin(process.env.NEXT_PUBLIC_SCRIPT_APP_ORIGIN)
    ?? defaultAppOriginForBuild());
  const generatedAtByVersion = Object.fromEntries(
    PUBLISHED_VERSION_KEYS.map((version) => [version, readGeneratedAt(version, datasetRoot)]),
  ) as Record<VersionKey, string>;
  const generatedAt = options.now
    ? options.now().toISOString()
    : new Date(Math.max(
      ...PUBLISHED_VERSION_KEYS.map((version) => Date.parse(generatedAtByVersion[version])),
    )).toISOString();
  const releaseId = options.releaseId ?? 'local';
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
        ),
      );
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
      sourcesById: sourceRecordsById(characters, loreEntries),
      allowBaselineTermSummaries,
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

  for (const { version, serializedIndex } of termIndexes) {
    fs.writeFileSync(path.join(paths.termIndexDir, `${version}.json`), serializedIndex);

    if (version === TERM_INDEX_LATEST_VERSION_KEY) {
      fs.writeFileSync(path.join(paths.termIndexDir, 'latest.json'), serializedIndex);
    }
  }

  if (options.bundleWidget !== false) {
    const build = options.bundleBuilder ?? (await import('esbuild')).build;
    const loaderEntryPoint = channel === 'preview'
      ? 'src/modules/catalog/terms/widget/entrypoint/preview-loader.ts'
      : 'src/modules/catalog/terms/widget/entrypoint/loader.ts';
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
      [
        'src/entrypoints/workshop-controller.ts',
        paths.workshopControllerBundle,
        false,
        workshopDefinitions,
      ],
      [
        'src/entrypoints/workshop-controller.ts',
        paths.workshopControllerMinBundle,
        true,
        workshopDefinitions,
      ],
    ] as const;
    for (const [entryPoint, outfile, minify, define] of bundles) {
      await buildWidgetBundle(build, entryPoint, outfile, minify, define);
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
): Promise<void> {
  await build({
    entryPoints: [path.join(projectRoot, entryPoint)],
    outfile,
    absWorkingDir: projectRoot,
    bundle: true,
    define,
    format: 'esm',
    target: 'es2022',
    sourcemap: false,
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
  };
}

function readWorkshopDymodPublicKeyRegistry(
  channel: ScriptChannel,
  releaseId: string,
  configured: unknown,
): unknown {
  if (configured === null) {
    if (releaseId === 'local') return null;
    throw new Error(
      'Workshop controller public key registry cannot be disabled for release builds',
    );
  }

  let input: unknown = configured;
  if (input === undefined) {
    const raw =
      process.env.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY;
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
  sourcesById,
  allowBaselineTermSummaries,
}: {
  version: VersionKey;
  summaryRoot: string;
  records: readonly TermRecord[];
  sourcesById: Map<string, SourceRecord>;
  allowBaselineTermSummaries: boolean;
}): Record<string, string> {
  const pathname = termSummaryOutputPath(summaryRoot, version);
  if (!fs.existsSync(pathname)) {
    throw new Error(`missing term summary file: ${version} ${pathname}`);
  }
  const file = readTermSummaryFile(pathname);
  validateTermSummaryFileHeader(file, version);

  const expectedIds = new Set(records.map((record) => record.id));
  for (const id of Object.keys(file.records)) {
    if (!expectedIds.has(id)) {
      throw new Error(`unknown term summary record: ${version} ${id}`);
    }
  }

  const summaries: Record<string, string> = {};
  for (const record of records) {
    const summaryRecord = file.records[record.id];
    if (!summaryRecord) {
      throw new Error(`missing term summary: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.kind !== record.kind || summaryRecord.title !== record.title) {
      throw new Error(`mismatched term summary record: ${version} ${record.id} ${record.title}`);
    }

    const source = sourcesById.get(record.id);
    if (!source) {
      throw new Error(`missing term summary source: ${version} ${record.id} ${record.title}`);
    }
    const currentSourceHash = termSummarySourceHash(source);
    if (summaryRecord.sourceHash !== currentSourceHash) {
      throw new Error(`stale term summary: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.promptVersion !== TERM_SUMMARY_PROMPT_VERSION) {
      throw new Error(`stale term summary prompt: ${version} ${record.id} ${record.title}`);
    }
    if (!isTermSummaryGeneratedBy(summaryRecord.generatedBy)) {
      throw new Error(`invalid term summary generator: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.generatedBy === TERM_SUMMARY_GENERATED_BY_BASELINE && !allowBaselineTermSummaries) {
      throw new Error(`baseline term summary rejected: ${version} ${record.id} ${record.title}`);
    }
    const qualityIssues = Array.isArray(summaryRecord.qualityIssues) ? summaryRecord.qualityIssues : [];
    if (qualityIssues.length > 0) {
      throw new Error(`invalid term summary quality issues: ${version} ${record.id} ${record.title} ${qualityIssues.join(', ')}`);
    }
    const diagnosticIssues = diagnoseTermSummary(summaryRecord.summary, record.title);
    if (diagnosticIssues.length > 0) {
      throw new Error(`invalid term summary: ${version} ${record.id} ${record.title} ${diagnosticIssues.join(', ')}`);
    }
    summaries[record.id] = summaryRecord.summary.trim();
  }

  return summaries;
}

function validateTermSummaryFileHeader(file: TermSummaryFile, version: VersionKey): void {
  if (file.version !== version) {
    throw new Error(`invalid term summary version: expected ${version}, received ${file.version}`);
  }
  if (file.promptVersion !== TERM_SUMMARY_PROMPT_VERSION) {
    throw new Error(`stale term summary file prompt: ${version}`);
  }
  if (file.maxSummaryChars !== MAX_TERM_SUMMARY_CHARS) {
    throw new Error(`invalid term summary max chars: ${version}`);
  }
}

function sourceRecordsById(
  characters: readonly CharacterRecord[],
  loreEntries: readonly LoreRecord[],
): Map<string, SourceRecord> {
  const sourcesById = new Map<string, SourceRecord>();
  for (const character of characters) {
    if (character.enabled) {
      sourcesById.set(`character:${character.name}`, { kind: 'character', value: character });
    }
  }
  for (const entry of loreEntries) {
    if (entry.enabled) {
      sourcesById.set(`lore:${entry.category}:${entry.id}`, { kind: 'lore', value: entry });
    }
  }
  return sourcesById;
}

function isTermSummaryGeneratedBy(value: string): value is TermSummaryGeneratedBy {
  return value === TERM_SUMMARY_GENERATED_BY_BASELINE
    || value === TERM_SUMMARY_GENERATED_BY_LLM
    || value === TERM_SUMMARY_GENERATED_BY_MANUAL;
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

function defaultAssetOriginForBuild(): string {
  if (process.env.VERCEL_ENV === 'production') return DEFAULT_SCRIPT_PROD_ZONE_ORIGIN;
  if (process.env.VERCEL_ENV === 'preview') return DEFAULT_SCRIPT_PREVIEW_ZONE_ORIGIN;
  return DEFAULT_SCRIPT_ASSET_ORIGIN;
}

function defaultCanonicalOriginForBuild(): string {
  if (process.env.VERCEL_ENV === 'production') return DEFAULT_SCRIPT_PROD_APP_ORIGIN;
  if (process.env.VERCEL_ENV === 'preview') return DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN;
  return DEFAULT_SCRIPT_APP_ORIGIN;
}

function defaultAppOriginForBuild(): string {
  const configured = configuredOrigin(process.env.NEXT_PUBLIC_SITE_URL);
  if (configured) {
    return configured;
  }
  if (process.env.VERCEL_ENV === 'production') {
    return DEFAULT_SCRIPT_PROD_APP_ORIGIN;
  }
  if (process.env.VERCEL_ENV === 'preview') {
    return DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN;
  }

  return configuredOrigin(process.env.VERCEL_BRANCH_URL) ?? DEFAULT_SCRIPT_APP_ORIGIN;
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
    } else if (arg === '--allow-baseline-term-summaries') {
      args.allowBaselineTermSummaries = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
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
  pnpm build:script --allow-baseline-term-summaries
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  loadScriptsToolingEnv(
    options.channel === 'preview' ? 'development' : 'production',
  );
  buildScriptAssets(options).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
