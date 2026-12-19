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

/**
 * A shipped version below current that its writer still emits while that
 * version represents the value exactly. A lineage registers one only while a
 * supported reader that cannot read the current version can still receive its
 * bytes. `lower` is a pure projection of the validated current value into the
 * version's wire input; no content predicate chooses the version.
 */
export type DownlevelVersion<Current, Version extends number = number, Wire = unknown> = Readonly<{
  schemaVersion: Version;
  /** The version's frozen wire schema. */
  schema: z.ZodType<Wire>;
  lower(current: Current): unknown;
  /**
   * An optional cheap precondition beside `lower`: false only for a value this
   * version's frozen reader cannot restore, whose exactness check would fail
   * anyway. It never admits a version; the round trip decides every other.
   */
  mayRepresent?(current: Current): boolean;
}>;

/** The lineage's own reader, from wire to the current value it reads back as. */
export type DownlevelReadBack = (wire: unknown) =>
  | Readonly<{ success: true; data: unknown }>
  | Readonly<{ success: false }>;

export type DownlevelWireResult<Wire> =
  | Readonly<{ success: true; data: Wire }>
  | Readonly<{ success: false }>;

type WireFormat = 'value' | 'json';

// Structured clone preserves an explicit undefined. JSON omits it on objects.
// Array positions, typed bytes and the other equality checks stay exact.
function memberKeys(record: Record<string, unknown>, format: WireFormat) {
  const keys = Object.keys(record);
  return format === 'json' ? keys.filter(key => record[key] !== undefined) : keys;
}

function isDeepEqualValue(left: unknown, right: unknown, format: WireFormat): boolean {
  if (Object.is(left, right)) return true;
  if (
    typeof left !== 'object' || left === null
    || typeof right !== 'object' || right === null
    || Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)
  ) {
    return false;
  }
  if (ArrayBuffer.isView(left) || left instanceof ArrayBuffer) {
    const leftBytes = left instanceof ArrayBuffer
      ? new Uint8Array(left)
      : new Uint8Array(left.buffer, left.byteOffset, left.byteLength);
    const rightBytes = right instanceof ArrayBuffer
      ? new Uint8Array(right)
      : ArrayBuffer.isView(right)
        ? new Uint8Array(right.buffer, right.byteOffset, right.byteLength)
        : null;
    return rightBytes !== null
      && leftBytes.byteLength === rightBytes.byteLength
      && leftBytes.every((byte, index) => byte === rightBytes[index]);
  }
  if (Array.isArray(left)) {
    return Array.isArray(right)
      && left.length === right.length
      && left.every((item, index) => isDeepEqualValue(item, right[index], format));
  }
  const prototype = Object.getPrototypeOf(left) as unknown;
  if (prototype !== Object.prototype && prototype !== null) return false;
  const leftRecord = left as Record<string, unknown>;
  const leftKeys = memberKeys(leftRecord, format);
  const rightRecord = right as Record<string, unknown>;
  return leftKeys.length === memberKeys(rightRecord, format).length
    && leftKeys.every((key) => (
      Object.prototype.hasOwnProperty.call(right, key)
      && isDeepEqualValue(leftRecord[key], rightRecord[key], format)
    ));
}

/**
 * The read-back equality every down-level exactness check uses, for a caller
 * that reads its candidate wire back through another authenticated path.
 */
export function downlevelReadBackEquals(readBack: unknown, reference: unknown): boolean {
  return isDeepEqualValue(readBack, reference, 'value');
}

/**
 * Projects a current value into one registered version. The result is that
 * version's validated wire only when its frozen schema admits the projection
 * and the lineage reader reads it back deep-equal to `reference` (by default
 * the value itself), so an approximation never replaces the current version.
 */
export function lowerDownlevelExactly<Current, Wire>(
  version: DownlevelVersion<Current, number, Wire>,
  current: Current,
  readBack: DownlevelReadBack,
  reference: unknown = current,
  format: WireFormat = 'value',
): DownlevelWireResult<Wire> {
  if (version.mayRepresent?.(current) === false) return { success: false };
  const lowered = version.schema.safeParse(version.lower(current));
  if (!lowered.success) return { success: false };
  const read = readBack(lowered.data);
  return read.success && isDeepEqualValue(read.data, reference, format)
    ? { success: true, data: lowered.data }
    : { success: false };
}

/**
 * Down-level emission: the wire of the lowest registered version that
 * represents the value exactly. Failure means only the current version does.
 */
export function lowestRepresentableDownlevel<Current, Wire>(
  downlevel: readonly DownlevelVersion<Current, number, Wire>[],
  current: Current,
  readBack: DownlevelReadBack,
  reference: unknown = current,
  format: WireFormat = 'value',
): DownlevelWireResult<Wire> {
  for (const version of downlevel) {
    const lowered = lowerDownlevelExactly(version, current, readBack, reference, format);
    if (lowered.success) return lowered;
  }
  return { success: false };
}

/** Registered versions must be distinct, ascending and below current. */
function assertDownlevelVersions(
  currentVersion: number,
  downlevel: readonly Readonly<{ schemaVersion: number }>[],
): void {
  downlevel.forEach(({ schemaVersion }, index) => {
    if (
      !Number.isSafeInteger(schemaVersion)
      || schemaVersion < 1
      || schemaVersion >= currentVersion
      || (index > 0 && schemaVersion <= downlevel[index - 1].schemaVersion)
    ) {
      throw new TypeError('Down-level versions must ascend below the current version');
    }
  });
}

/**
 * A down-level registration on an Envelope codec: the version's Envelope
 * schema and a pure projection of validated current data into its `data`.
 */
export type VersionedEnvelopeDownlevel<
  CurrentData,
  Version extends number = number,
  EnvelopeSchema extends z.ZodType<SchemaEnvelope<number, unknown>> = z.ZodType<
    SchemaEnvelope<Version, unknown>
  >,
> = Readonly<{
  schemaVersion: Version;
  envelopeSchema: EnvelopeSchema;
  lower(current: CurrentData): unknown;
}>;

// Without registrations the parameter is its constraint, whose version is the
// unregistered `number`.
type DownlevelVersionOf<Downlevel extends readonly VersionedEnvelopeDownlevel<never>[]> =
  number extends Downlevel[number]['schemaVersion'] ? never : Downlevel[number]['schemaVersion'];
type DownlevelEnvelope<Downlevel extends readonly VersionedEnvelopeDownlevel<never>[]> =
  number extends Downlevel[number]['schemaVersion']
    ? never
    : z.output<Downlevel[number]['envelopeSchema']>;

function createCodecOperations<
  const Version extends number,
  CurrentData,
  PersistedSchema extends z.ZodType,
  DecodedSchema extends z.ZodType<SchemaEnvelope<Version, CurrentData>>,
  const Downlevel extends readonly VersionedEnvelopeDownlevel<CurrentData>[] =
    readonly VersionedEnvelopeDownlevel<CurrentData>[],
>(options: Readonly<{
  schemaVersion: Version;
  currentSchema: ReturnType<typeof createEnvelopeSchema<Version, z.ZodType<CurrentData>>>;
  persistedSchema: PersistedSchema;
  decodedSchema: DecodedSchema;
  downlevel?: Downlevel;
}>) {
  const { currentSchema, persistedSchema, decodedSchema } = options;
  type Encoded = SchemaEnvelope<Version, CurrentData> | DownlevelEnvelope<Downlevel>;
  const downlevel = (options.downlevel ?? []).map((registration) => ({
    schemaVersion: registration.schemaVersion,
    schema: registration.envelopeSchema,
    lower: (current: CurrentData) => ({
      schemaVersion: registration.schemaVersion,
      data: registration.lower(current),
    }),
  }));
  assertDownlevelVersions(options.schemaVersion, downlevel);
  const readBack: DownlevelReadBack = (wire) => {
    const decoded = decodedSchema.safeParse(wire);
    return decoded.success ? { success: true, data: decoded.data.data } : { success: false };
  };
  const encodeCurrent = (data: CurrentData): SchemaEnvelope<Version, CurrentData> => (
    currentSchema.parse({ schemaVersion: options.schemaVersion, data })
  );
  /**
   * The lowest registered version whose projection validates and reads back
   * through this codec's own decoder to the validated data; current otherwise.
   */
  const encode = (data: CurrentData, format: WireFormat): Encoded => {
    const current = encodeCurrent(data);
    const lowered = lowestRepresentableDownlevel(downlevel, current.data, readBack, current.data, format);
    return lowered.success ? lowered.data as Encoded : current;
  };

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
    encode(data: CurrentData): Encoded {
      return encode(data, 'value');
    },
    /**
     * Encodes at exactly one registered version or the current one, never
     * re-choosing, so sealed replay reproduces a recorded identity. A
     * down-level version must still represent the data exactly.
     */
    encodeAt(schemaVersion: Version | DownlevelVersionOf<Downlevel>, data: CurrentData): Encoded {
      const current = encodeCurrent(data);
      if (schemaVersion === options.schemaVersion) return current;
      const registration = downlevel.find((candidate) => candidate.schemaVersion === schemaVersion);
      if (registration === undefined) {
        throw new TypeError(`Envelope v${schemaVersion} is not a registered down-level version`);
      }
      const lowered = lowerDownlevelExactly(registration, current.data, readBack);
      if (!lowered.success) {
        throw new TypeError(`Envelope v${schemaVersion} cannot represent this value exactly`);
      }
      return lowered.data as Encoded;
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
      return JSON.stringify(encode(data, 'json'));
    },
  });
}

type AtVersion<Version extends number> = Readonly<{ schemaVersion: Version }>;

/** Rejects a `persistedSchema` whose output at the current version is not the current Envelope. */
type CurrentBranch<Persisted, Version extends number, CurrentData> =
  [Extract<Persisted, AtVersion<Version>>] extends [SchemaEnvelope<Version, CurrentData>]
    ? unknown
    : Readonly<{ persistedSchema: 'Its output at the current schemaVersion must be the current Envelope' }>;

/** `migrate` reads only historical outputs; a lineage without one has none. */
type Migration<Historical, CurrentData> = [Historical] extends [never]
  ? Readonly<{ migrate?: never }>
  : Readonly<{ migrate: (persisted: Historical) => CurrentData }>;

function isEnvelopeAt<Version extends number>(
  value: unknown,
  schemaVersion: Version,
): value is SchemaEnvelope<Version, unknown> {
  return typeof value === 'object' && value !== null
    && 'schemaVersion' in value && value.schemaVersion === schemaVersion;
}

/**
 * Writers emit the current version unless `downlevel` registers shipped
 * versions, ascending, that an independently surviving reader still needs:
 * then `encode` emits the lowest one that represents the data exactly.
 *
 * The `persistedSchema` branch that yields the current `schemaVersion`
 * validates its `data` once with `dataSchema`, or with a schema that reads
 * in-band historical content as that data, and decoding returns it as is.
 * `migrate` reads only the other, historical outputs; its result is validated
 * against `dataSchema`. A discriminated `persistedSchema`, or a plain union
 * that lists the current branch first, parses a current Envelope only once.
 */
export function createVersionedEnvelopeCodec<
  const Version extends number,
  CurrentData,
  Persisted,
  // Defaults to its constraint: an empty-tuple default would be fixed before
  // `lower` is contextually typed, and explicit type arguments may omit it.
  const Downlevel extends readonly VersionedEnvelopeDownlevel<CurrentData>[] =
    readonly VersionedEnvelopeDownlevel<CurrentData>[],
>(options: Readonly<{
  schemaVersion: Version;
  dataSchema: z.ZodType<CurrentData>;
  persistedSchema: z.ZodType<Persisted>;
  downlevel?: Downlevel;
}> & CurrentBranch<Persisted, Version, CurrentData>
  & Migration<Exclude<Persisted, AtVersion<Version>>, CurrentData>) {
  const currentSchema = createEnvelopeSchema(options.schemaVersion, options.dataSchema);
  const { migrate } = options as Readonly<{ migrate?: (persisted: unknown) => CurrentData }>;
  const decodedSchema = options.persistedSchema.transform(
    (persisted, context): SchemaEnvelope<Version, CurrentData> => {
      if (isEnvelopeAt(persisted, options.schemaVersion)) {
        return { schemaVersion: options.schemaVersion, data: persisted.data as CurrentData };
      }
      const parsed = options.dataSchema.safeParse(migrate!(persisted));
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
    downlevel: options.downlevel,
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

/**
 * Persisted or shipped lineage whose only version is still current. It decodes
 * like a current-only codec; the separate name records the persisted-reader
 * lifecycle, so adding a historical branch later replaces this declaration
 * with `createVersionedEnvelopeCodec`.
 */
export function createSingleVersionEnvelopeCodec<
  const Version extends number,
  CurrentData,
>(options: Readonly<{
  schemaVersion: Version;
  dataSchema: z.ZodType<CurrentData>;
}>) {
  return createCurrentVersionedEnvelopeCodec(options);
}

/** Current messages use an Envelope. A legacy peer puts its version beside the message fields. */
export function createVersionedMessageCodec<const Version extends number, Message>({
  schemaVersion,
  legacyVersion,
  dataSchema,
}: Readonly<{
  schemaVersion: Version;
  legacyVersion: number;
  dataSchema: z.ZodType<Message>;
}>) {
  const tag = createUnversionedLegacySchema(z.object({ version: z.literal(legacyVersion) }));
  const legacy = z.unknown().refine((value) => tag.safeParse(value).success, { path: ['version'] })
    .pipe(dataSchema)
    .transform((data) => ({ data }));
  return createVersionedEnvelopeCodec({
    schemaVersion,
    dataSchema,
    persistedSchema: z.union([createEnvelopeSchema(schemaVersion, dataSchema), legacy]),
    migrate: (persisted) => persisted.data,
  });
}
