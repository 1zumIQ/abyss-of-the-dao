import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  isRegisteredVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import { z } from 'zod';

export const SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION = 6 as const;
export const SCRIPT_CHANNELS = ['prod', 'preview'] as const;
export const LATEST_CACHE_CONTROL = 'public, max-age=0, must-revalidate, s-maxage=86400';
export const RELEASE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const LEGACY_LATEST_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';
const REVALIDATING_FIVE_MINUTE_LATEST_CACHE_CONTROL =
  'public, max-age=0, must-revalidate, s-maxage=300';

export type ScriptChannel = (typeof SCRIPT_CHANNELS)[number];

const safeTokenSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u));

const generatedAtSchema = z.string()
  .refine((value) => Number.isFinite(Date.parse(value)), 'Expected a valid timestamp')
  .transform((value) => new Date(value).toISOString());

const originSchema = z.string()
  .transform((value) => value.trim())
  .pipe(
    z.string()
      .refine(isHttpOrigin, 'Expected an HTTP(S) origin')
      .transform((value) => new URL(value).origin),
  );

const sourceVersionSchema = z.custom<VersionKey>(
  isRegisteredVersionKey,
  'Expected a registered catalog version',
);

const termIndexPathSchema = z.string().refine(
  isRegisteredTermIndexPath,
  'Expected a registered term index path',
);

const scriptReleaseManifestFilesV5 = z.object({
  loader: z.literal('daoyuan-term-widget.js'),
  loaderMin: z.literal('daoyuan-term-widget.min.js'),
  runtime: z.literal('daoyuan-term-widget.runtime.js'),
  runtimeMin: z.literal('daoyuan-term-widget.runtime.min.js'),
  applause: z.literal('daoyuan-applause.js').optional(),
  applauseMin: z.literal('daoyuan-applause.min.js').optional(),
  workshop: z.literal('daoyuan-workshop.js').optional(),
  workshopMin: z.literal('daoyuan-workshop.min.js').optional(),
  workshopController: z.literal('daoyuan-workshop-controller.js').optional(),
  workshopControllerMin: z.literal('daoyuan-workshop-controller.min.js').optional(),
  termIndexLatest: z.literal('term-index/latest.json'),
  termIndexes: z.array(termIndexPathSchema).min(1),
});

const scriptReleaseManifestFilesV6 = scriptReleaseManifestFilesV5.extend({
  workshopSentry: z.literal('daoyuan-workshop-sentry.js').optional(),
});

const scriptReleaseManifestBaseFields = {
  channel: z.enum(SCRIPT_CHANNELS),
  releaseId: safeTokenSchema,
  gitSha: safeTokenSchema,
  sourceVersion: sourceVersionSchema,
  generatedAt: generatedAtSchema,
  assetOrigin: originSchema,
  appOrigin: originSchema,
  files: scriptReleaseManifestFilesV5,
} as const;

const scriptReleaseManifestFields = {
  ...scriptReleaseManifestBaseFields,
  files: scriptReleaseManifestFilesV6,
  cache: z.object({
    latest: z.literal(LATEST_CACHE_CONTROL),
    release: z.literal(RELEASE_CACHE_CONTROL),
  }),
} as const;

const scriptReleaseManifestV5Fields = {
  ...scriptReleaseManifestBaseFields,
  cache: z.object({
    latest: z.literal(LATEST_CACHE_CONTROL),
    release: z.literal(RELEASE_CACHE_CONTROL),
  }),
} as const;

const legacyScriptReleaseManifestFields = {
  ...scriptReleaseManifestBaseFields,
  cache: z.object({
    latest: z.literal(LEGACY_LATEST_CACHE_CONTROL),
    release: z.literal(RELEASE_CACHE_CONTROL),
  }),
} as const;

const fiveMinuteScriptReleaseManifestFields = {
  ...scriptReleaseManifestBaseFields,
  cache: z.object({
    latest: z.literal(REVALIDATING_FIVE_MINUTE_LATEST_CACHE_CONTROL),
    release: z.literal(RELEASE_CACHE_CONTROL),
  }),
} as const;

export const scriptReleaseManifestDataSchema = z.object(scriptReleaseManifestFields)
  .superRefine(validateScriptReleaseManifest);

const scriptReleaseManifestV1Schema = z.object({
  schemaVersion: z.literal(1),
  ...legacyScriptReleaseManifestFields,
}).superRefine(validateScriptReleaseManifest);

const scriptReleaseManifestV2DataSchema = z.object(legacyScriptReleaseManifestFields)
  .superRefine(validateScriptReleaseManifest);

const scriptReleaseManifestV2Schema = createEnvelopeSchema(
  2,
  scriptReleaseManifestV2DataSchema,
);

const scriptReleaseManifestV3Schema = createEnvelopeSchema(
  3,
  z.object(fiveMinuteScriptReleaseManifestFields)
    .superRefine(validateScriptReleaseManifest),
);

const scriptReleaseManifestV4Schema = createEnvelopeSchema(
  4,
  z.object(fiveMinuteScriptReleaseManifestFields)
    .superRefine(validateScriptReleaseManifest),
);

const scriptReleaseManifestV5Schema = createEnvelopeSchema(
  5,
  z.object(scriptReleaseManifestV5Fields)
    .superRefine(validateScriptReleaseManifest),
);

const scriptReleaseManifestV6Schema = createEnvelopeSchema(
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  scriptReleaseManifestDataSchema,
);

const persistedScriptReleaseManifestSchema = z.discriminatedUnion('schemaVersion', [
  scriptReleaseManifestV1Schema,
  scriptReleaseManifestV2Schema,
  scriptReleaseManifestV3Schema,
  scriptReleaseManifestV4Schema,
  scriptReleaseManifestV5Schema,
  scriptReleaseManifestV6Schema,
]);

export type ScriptReleaseManifest = z.infer<typeof scriptReleaseManifestDataSchema>;
export type ScriptReleaseManifestEnvelope = SchemaEnvelope<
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

export function createScriptReleaseManifest({
  channel,
  releaseId,
  gitSha,
  generatedAt,
  assetOrigin,
  appOrigin,
  includeApplause = true,
  includeWorkshop = true,
  includeWorkshopSentry = includeWorkshop,
}: {
  channel: ScriptChannel;
  releaseId: string;
  gitSha: string;
  generatedAt: string;
  assetOrigin: string;
  appOrigin: string;
  includeApplause?: boolean;
  includeWorkshop?: boolean;
  includeWorkshopSentry?: boolean;
}): ScriptReleaseManifest {
  return scriptReleaseManifestDataSchema.parse({
    channel,
    releaseId,
    gitSha,
    sourceVersion: TERM_INDEX_LATEST_VERSION_KEY,
    generatedAt,
    assetOrigin,
    appOrigin,
    cache: {
      latest: LATEST_CACHE_CONTROL,
      release: RELEASE_CACHE_CONTROL,
    },
    files: {
      loader: 'daoyuan-term-widget.js',
      loaderMin: 'daoyuan-term-widget.min.js',
      runtime: 'daoyuan-term-widget.runtime.js',
      runtimeMin: 'daoyuan-term-widget.runtime.min.js',
      ...(includeApplause ? {
        applause: 'daoyuan-applause.js' as const,
        applauseMin: 'daoyuan-applause.min.js' as const,
      } : {}),
      ...(includeWorkshop ? {
        workshop: 'daoyuan-workshop.js' as const,
        workshopMin: 'daoyuan-workshop.min.js' as const,
        workshopController: 'daoyuan-workshop-controller.js' as const,
        workshopControllerMin: 'daoyuan-workshop-controller.min.js' as const,
      } : {}),
      ...(includeWorkshopSentry ? {
        workshopSentry: 'daoyuan-workshop-sentry.js' as const,
      } : {}),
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

function migrateScriptReleaseManifest(
  persisted: PersistedScriptReleaseManifest,
): ScriptReleaseManifest {
  if (persisted.schemaVersion === SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION) {
    return persisted.data;
  }

  const legacy = persisted.schemaVersion === 1 ? persisted : persisted.data;
  return scriptReleaseManifestDataSchema.parse({
    ...legacy,
    cache: {
      ...legacy.cache,
      latest: LATEST_CACHE_CONTROL,
    },
  });
}

function manifestDecodeError(schemaVersion: string, cause: unknown): Error {
  return new Error(
    `Failed to decode script release manifest (schemaVersion: ${schemaVersion}).`,
    { cause },
  );
}

function schemaVersionLabel(value: unknown): string {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    return 'missing';
  }
  const schemaVersion = value.schemaVersion;
  return typeof schemaVersion === 'number' || typeof schemaVersion === 'string'
    ? String(schemaVersion)
    : 'invalid';
}

function validateScriptReleaseManifest(
  manifest: {
    sourceVersion: VersionKey;
    files: {
      applause?: 'daoyuan-applause.js';
      applauseMin?: 'daoyuan-applause.min.js';
      workshop?: 'daoyuan-workshop.js';
      workshopMin?: 'daoyuan-workshop.min.js';
      workshopController?: 'daoyuan-workshop-controller.js';
      workshopControllerMin?: 'daoyuan-workshop-controller.min.js';
      workshopSentry?: 'daoyuan-workshop-sentry.js';
      termIndexes: string[];
    };
  },
  context: z.RefinementCtx,
): void {
  if ((manifest.files.applause === undefined) !== (manifest.files.applauseMin === undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['files'],
      message: 'Script release manifest must declare both applause files',
    });
  }
  const workshopFiles = [
    manifest.files.workshop,
    manifest.files.workshopMin,
    manifest.files.workshopController,
    manifest.files.workshopControllerMin,
  ];
  if (
    workshopFiles.some((value) => value === undefined)
    && workshopFiles.some((value) => value !== undefined)
  ) {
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

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && url.username === ''
      && url.password === ''
      && url.pathname === '/'
      && url.search === ''
      && url.hash === '';
  } catch {
    return false;
  }
}
