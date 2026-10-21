import { z } from 'zod';

export type SchemaEnvelope<Version extends number, Data> = Readonly<{
  schemaVersion: Version;
  data: Data;
}>;

export const VERSIONED_ENVELOPE_CODEC_KIND = '@daoyuan/schema/versioned-envelope-codec' as const;

export type VersionedEnvelopeDecoder<CurrentData> = Readonly<{
  codecKind: typeof VERSIONED_ENVELOPE_CODEC_KIND;
  decode(value: unknown): SchemaEnvelope<number, CurrentData>;
}>;

export type VersionedEnvelopeStorageCodec<CurrentData> = Readonly<{
  codecKind: typeof VERSIONED_ENVELOPE_CODEC_KIND;
  safeDecodeJson(raw: string):
    | { success: true; data: SchemaEnvelope<number, CurrentData> }
    | { success: false; error: z.ZodError };
  encodeJson(data: CurrentData): string;
}>;

export function createEnvelopeSchema<
  const Version extends number,
  DataSchema extends z.ZodType,
>(schemaVersion: Version, dataSchema: DataSchema) {
  return z.object({
    schemaVersion: z.literal(schemaVersion),
    data: dataSchema,
  });
}

/** Prevents an unknown future Envelope from being accepted by a legacy object schema. */
export function createUnversionedLegacySchema<Schema extends z.ZodType>(schema: Schema) {
  return z.unknown().superRefine((value, context) => {
    if (
      typeof value === 'object'
      && value !== null
      && Object.prototype.hasOwnProperty.call(value, 'schemaVersion')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['schemaVersion'],
        message: 'Versioned values cannot fall back to an unversioned legacy decoder',
      });
    }
  }).pipe(schema);
}

function createCodecOperations<
  const Version extends number,
  CurrentData,
  PersistedSchema extends z.ZodType,
  DecodedSchema extends z.ZodType<SchemaEnvelope<Version, CurrentData>>,
>(options: Readonly<{
  schemaVersion: Version;
  currentSchema: ReturnType<typeof createEnvelopeSchema<Version, z.ZodType<CurrentData>>>;
  persistedSchema: PersistedSchema;
  decodedSchema: DecodedSchema;
}>) {
  const { currentSchema, persistedSchema, decodedSchema } = options;

  return Object.freeze({
    codecKind: VERSIONED_ENVELOPE_CODEC_KIND,
    schemaVersion: options.schemaVersion,
    currentSchema,
    persistedSchema,
    decodedSchema,
    decode(value: unknown): SchemaEnvelope<Version, CurrentData> {
      return decodedSchema.parse(value);
    },
    safeDecode(value: unknown): z.ZodSafeParseResult<SchemaEnvelope<Version, CurrentData>> {
      return decodedSchema.safeParse(value);
    },
    encode(data: CurrentData): SchemaEnvelope<Version, CurrentData> {
      return currentSchema.parse({ schemaVersion: options.schemaVersion, data });
    },
    decodeJson(raw: string): SchemaEnvelope<Version, CurrentData> {
      return decodedSchema.parse(JSON.parse(raw) as unknown);
    },
    safeDecodeJson(raw: string):
      | { success: true; data: SchemaEnvelope<Version, CurrentData> }
      | { success: false; error: z.ZodError } {
      try {
        return decodedSchema.safeParse(JSON.parse(raw) as unknown);
      } catch (error) {
        return {
          success: false as const,
          error: new z.ZodError([{
            code: 'custom',
            path: [],
            message: error instanceof Error ? error.message : 'Invalid JSON',
          }]),
        };
      }
    },
    /** Reads canonical JSON first, falling back only when the legacy scalar is not JSON syntax. */
    decodeJsonOrLegacyScalar(raw: string): SchemaEnvelope<Version, CurrentData> {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        return decodedSchema.parse(raw);
      }
      return decodedSchema.parse(parsed);
    },
    /** Never reinterprets a valid-but-unsupported JSON Envelope as a legacy string. */
    safeDecodeJsonOrLegacyScalar(raw: string): z.ZodSafeParseResult<SchemaEnvelope<Version, CurrentData>> {
      try {
        return decodedSchema.safeParse(JSON.parse(raw) as unknown);
      } catch {
        return decodedSchema.safeParse(raw);
      }
    },
    encodeJson(data: CurrentData): string {
      return JSON.stringify(currentSchema.parse({ schemaVersion: options.schemaVersion, data }));
    },
  });
}

export function createVersionedEnvelopeCodec<
  const Version extends number,
  CurrentData,
  Persisted,
>(options: Readonly<{
  schemaVersion: Version;
  dataSchema: z.ZodType<CurrentData>;
  persistedSchema: z.ZodType<Persisted>;
  migrate: (persisted: Persisted) => CurrentData;
}>) {
  const currentSchema = createEnvelopeSchema(options.schemaVersion, options.dataSchema);
  const decodedSchema = options.persistedSchema.transform(
    (persisted, context): SchemaEnvelope<Version, CurrentData> => {
      const parsed = options.dataSchema.safeParse(options.migrate(persisted));
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
        }
        return z.NEVER;
      }
      return {
        schemaVersion: options.schemaVersion,
        data: parsed.data,
      };
    },
  );

  return createCodecOperations({
    schemaVersion: options.schemaVersion,
    currentSchema,
    persistedSchema: options.persistedSchema,
    decodedSchema,
  });
}

/**
 * Persisted or shipped lineage whose only version is still current. It keeps
 * the persisted-reader path of `createVersionedEnvelopeCodec`, so adding a
 * historical branch later changes only this declaration. Current-only
 * boundaries use `createCurrentVersionedEnvelopeCodec` instead.
 */
export function createSingleVersionEnvelopeCodec<
  const Version extends number,
  CurrentData,
>(options: Readonly<{
  schemaVersion: Version;
  dataSchema: z.ZodType<CurrentData>;
}>) {
  return createVersionedEnvelopeCodec({
    schemaVersion: options.schemaVersion,
    dataSchema: options.dataSchema,
    persistedSchema: createEnvelopeSchema(options.schemaVersion, options.dataSchema),
    migrate: (persisted) => persisted.data,
  });
}

/** Strict codec for current-only boundaries that have no historical reader lifecycle. */
export function createCurrentVersionedEnvelopeCodec<
  const Version extends number,
  CurrentData,
>(options: Readonly<{
  schemaVersion: Version;
  dataSchema: z.ZodType<CurrentData>;
}>) {
  const currentSchema = createEnvelopeSchema(options.schemaVersion, options.dataSchema);
  return createCodecOperations({
    schemaVersion: options.schemaVersion,
    currentSchema,
    persistedSchema: currentSchema,
    decodedSchema: currentSchema,
  });
}
