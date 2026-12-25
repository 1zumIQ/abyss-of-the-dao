import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
  schemaVersionLabel,
} from '@daoyuan/schema/versioned-envelope';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  isRegisteredVersionKey,
} from '@daoyuan/content/versioning';
import { termIndexCodec, termIndexDataSchema, type TermIndex } from '@daoyuan/content/terms/index';
import type { Target } from '@daoyuan/cli/target';
import * as z from 'zod';

export const SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION = 6 as const;
export const SCRIPT_CHANNELS = ['prod', 'preview'] as const;
export const LATEST_CACHE_CONTROL = 'public, max-age=0, must-revalidate, s-maxage=86400';
export const RELEASE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const LEGACY_LATEST_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';
const REVALIDATING_FIVE_MINUTE_LATEST_CACHE_CONTROL =
  'public, max-age=0, must-revalidate, s-maxage=300';

export type ScriptChannel = (typeof SCRIPT_CHANNELS)[number];

const scriptChannelSchema = z.enum(SCRIPT_CHANNELS);
export function parseScriptChannel(value: string | undefined): ScriptChannel {
  const parsed = scriptChannelSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Invalid channel: ${value ?? ''}`);
  return parsed.data;
}

/** The deployment a channel belongs to: its env files, trust domain, Sentry project and label. */
export function scriptDeploymentTarget(channel: ScriptChannel): Target {
  return channel === 'prod' ? 'production' : 'preview';
}

/** Object key prefix of a channel's mutable package, without a trailing slash. */
export function scriptLatestPrefix(channel: ScriptChannel): string {
  return `scripts/${channel}/latest`;
}

/** Object key prefix of a channel's immutable releases, or of one release, without a trailing slash. */
export function scriptReleasePrefix(channel: ScriptChannel, releaseId?: string): string {
  const releases = `scripts/${channel}/releases`;
  return releaseId === undefined ? releases : `${releases}/${releaseId}`;
}

export function createScriptReleaseId(date: Date, gitSha: string): string {
  const timestamp = date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
  return `${timestamp}-${gitSha.slice(0, 7)}`;
}

export function trimScriptOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

const safeTokenSchema = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u);
const originSchema = z.string().trim().pipe(termIndexDataSchema.shape.appOrigin);

const termIndexPathSchema = z.string().refine(
  isRegisteredTermIndexPath,
  'Expected a registered term index path',
);

const widgetFiles = {
  loader: 'daoyuan-term-widget.js',
  loaderMin: 'daoyuan-term-widget.min.js',
  runtime: 'daoyuan-term-widget.runtime.js',
  runtimeMin: 'daoyuan-term-widget.runtime.min.js',
} as const;
const applauseFiles = {
  applause: 'daoyuan-applause.js',
  applauseMin: 'daoyuan-applause.min.js',
} as const;
const workshopFiles = {
  workshop: 'daoyuan-workshop.js',
  workshopMin: 'daoyuan-workshop.min.js',
  workshopController: 'daoyuan-workshop-controller.js',
  workshopControllerMin: 'daoyuan-workshop-controller.min.js',
} as const;
export const SCRIPT_BUNDLES = {
  ...widgetFiles,
  ...applauseFiles,
  ...workshopFiles,
  workshopSentry: 'daoyuan-workshop-sentry.js',
} as const;

export const SCRIPT_MANIFEST_FILE = 'manifest.json';

const filesV5 = z.object({
  loader: z.literal(SCRIPT_BUNDLES.loader),
  loaderMin: z.literal(SCRIPT_BUNDLES.loaderMin),
  runtime: z.literal(SCRIPT_BUNDLES.runtime),
  runtimeMin: z.literal(SCRIPT_BUNDLES.runtimeMin),
  applause: z.literal(SCRIPT_BUNDLES.applause).optional(),
  applauseMin: z.literal(SCRIPT_BUNDLES.applauseMin).optional(),
  workshop: z.literal(SCRIPT_BUNDLES.workshop).optional(),
  workshopMin: z.literal(SCRIPT_BUNDLES.workshopMin).optional(),
  workshopController: z.literal(SCRIPT_BUNDLES.workshopController).optional(),
  workshopControllerMin: z.literal(SCRIPT_BUNDLES.workshopControllerMin).optional(),
  termIndexLatest: z.literal('term-index/latest.json'),
  termIndexes: z.array(termIndexPathSchema).min(1),
});

function cacheSchema<Latest extends string>(latest: Latest) {
  return z.object({
    latest: z.literal(latest),
    release: z.literal(RELEASE_CACHE_CONTROL),
  });
}

const baseFields = {
  channel: scriptChannelSchema,
  releaseId: safeTokenSchema,
  gitSha: safeTokenSchema,
  sourceVersion: termIndexDataSchema.shape.sourceVersion,
  generatedAt: termIndexDataSchema.shape.generatedAt,
  assetOrigin: originSchema,
  appOrigin: originSchema,
  files: filesV5,
} as const;
// v1 and v2.
const legacyFields = { ...baseFields, cache: cacheSchema(LEGACY_LATEST_CACHE_CONTROL) } as const;
// v3 and v4.
const fiveMinuteFields = {
  ...baseFields,
  cache: cacheSchema(REVALIDATING_FIVE_MINUTE_LATEST_CACHE_CONTROL),
} as const;
const v5Fields = { ...baseFields, cache: cacheSchema(LATEST_CACHE_CONTROL) } as const;

const currentManifest = z.object({
  ...v5Fields,
  files: filesV5.extend({
    workshopSentry: z.literal(SCRIPT_BUNDLES.workshopSentry).optional(),
  }),
});
const scriptReleaseManifestDataSchema = currentManifest.superRefine(validateScriptReleaseManifest);

const fiveMinuteDataSchema = z.object(fiveMinuteFields)
  .superRefine(validateScriptReleaseManifest);

const persistedScriptReleaseManifestSchema = z.discriminatedUnion('schemaVersion', [
  z.object({ schemaVersion: z.literal(1), ...legacyFields })
    .superRefine(validateScriptReleaseManifest),
  createEnvelopeSchema(2, z.object(legacyFields).superRefine(validateScriptReleaseManifest)),
  createEnvelopeSchema(3, fiveMinuteDataSchema),
  createEnvelopeSchema(4, fiveMinuteDataSchema),
  createEnvelopeSchema(5, z.object(v5Fields).superRefine(validateScriptReleaseManifest)),
  createEnvelopeSchema(SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION, scriptReleaseManifestDataSchema),
]);

export type ScriptReleaseManifest = z.infer<typeof scriptReleaseManifestDataSchema>;
type ScriptReleaseManifestEnvelope = SchemaEnvelope<
  typeof SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  ScriptReleaseManifest
>;

type PersistedScriptReleaseManifest = z.infer<typeof persistedScriptReleaseManifestSchema>;

export const scriptReleaseManifestCodec = createVersionedEnvelopeCodec<
  typeof SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  ScriptReleaseManifest,
  PersistedScriptReleaseManifest
>({
  schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  dataSchema: scriptReleaseManifestDataSchema,
  persistedSchema: persistedScriptReleaseManifestSchema,
  migrate: migrateScriptReleaseManifest,
});

/** The manifest of a package built from this checkout: every bundle and published term index. */
export function createScriptReleaseManifest(
  metadata: Omit<ScriptReleaseManifest, 'sourceVersion' | 'cache' | 'files'>,
): ScriptReleaseManifest {
  return scriptReleaseManifestDataSchema.parse({
    ...metadata,
    sourceVersion: TERM_INDEX_LATEST_VERSION_KEY,
    cache: {
      latest: LATEST_CACHE_CONTROL,
      release: RELEASE_CACHE_CONTROL,
    },
    files: {
      ...SCRIPT_BUNDLES,
      termIndexLatest: 'term-index/latest.json',
      termIndexes: PUBLISHED_VERSION_KEYS.map((version) => `term-index/${version}.json`),
    },
  });
}

export function decodeScriptReleaseManifest(value: unknown): ScriptReleaseManifestEnvelope {
  try {
    return scriptReleaseManifestCodec.decode(value);
  } catch (error) {
    throw manifestDecodeError(schemaVersionLabel(value), error);
  }
}

export function decodeScriptReleaseManifestJson(source: string): ScriptReleaseManifestEnvelope {
  let persisted: unknown;
  try {
    persisted = JSON.parse(source);
  } catch (error) {
    throw manifestDecodeError('unreadable', error);
  }
  return decodeScriptReleaseManifest(persisted);
}

export function serializeScriptReleaseManifest(manifest: ScriptReleaseManifest): string {
  return `${JSON.stringify(scriptReleaseManifestCodec.encode(manifest), null, 2)}\n`;
}

export function serializeTermIndex(index: TermIndex): string {
  return `${JSON.stringify(termIndexCodec.encode(index), null, 2)}\n`;
}

/**
 * Every file of a package in upload order: the bundles it declares, the latest
 * term index, the versioned ones, and the manifest last because it names them.
 */
export function scriptPackagePaths({ files }: ScriptReleaseManifest): string[] {
  const declared = new Set(Object.values(files).flat());
  return [
    ...Object.values(SCRIPT_BUNDLES).filter((bundle) => declared.has(bundle)),
    files.termIndexLatest,
    ...files.termIndexes,
    SCRIPT_MANIFEST_FILE,
  ];
}

/** A historical manifest at the current latest cache control; the codec validates the result. */
function migrateScriptReleaseManifest(
  persisted: Exclude<PersistedScriptReleaseManifest, { schemaVersion: typeof SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION }>,
): ScriptReleaseManifest {
  const legacy = persisted.schemaVersion === 1 ? persisted : persisted.data;
  return { ...legacy, cache: { ...legacy.cache, latest: LATEST_CACHE_CONTROL } };
}

function manifestDecodeError(schemaVersion: string, cause: unknown): Error {
  return new Error(
    `Failed to decode script release manifest (schemaVersion: ${schemaVersion}).`,
    { cause },
  );
}

function validateScriptReleaseManifest(
  manifest: Pick<z.output<typeof currentManifest>, 'sourceVersion' | 'files'>,
  context: z.RefinementCtx,
): void {
  const declared = new Set(Object.values(manifest.files).flat());
  const incomplete = (group: Readonly<Record<string, string>>) => {
    const present = Object.values(group).filter((file) => declared.has(file)).length;
    return present !== 0 && present !== Object.keys(group).length;
  };
  if (incomplete(applauseFiles)) {
    context.addIssue({
      code: 'custom',
      path: ['files'],
      message: 'Script release manifest must declare both applause files',
    });
  }
  if (incomplete(workshopFiles)) {
    context.addIssue({
      code: 'custom',
      path: ['files'],
      message: 'Script release manifest must declare all Workshop files',
    });
  }
  if (manifest.files.workshopSentry !== undefined
    && manifest.files.workshop === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['files'],
      message: 'Script release manifest Sentry files require Workshop files',
    });
  }

  const uniqueTermIndexes = new Set(manifest.files.termIndexes);
  if (uniqueTermIndexes.size !== manifest.files.termIndexes.length) {
    context.addIssue({
      code: 'custom',
      path: ['files', 'termIndexes'],
      message: 'Script release manifest term indexes must be unique',
    });
  }

  const sourceVersionPath = `term-index/${manifest.sourceVersion}.json`;
  if (!uniqueTermIndexes.has(sourceVersionPath)) {
    context.addIssue({
      code: 'custom',
      path: ['files', 'termIndexes'],
      message: `Script release manifest is missing source term index: ${sourceVersionPath}`,
    });
  }
}

function isRegisteredTermIndexPath(value: string): boolean {
  const match = /^term-index\/(v[0-9]+)\.json$/u.exec(value);
  return match !== null && isRegisteredVersionKey(match[1]);
}
