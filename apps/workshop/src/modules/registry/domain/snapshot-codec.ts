import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { visit, type JSONVisitor } from 'jsonc-parser';
import { z } from 'zod';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type RegistryCanonicalJson = Readonly<{
  canonicalJson: string;
  bytes: Uint8Array;
  byteLength: number;
}>;

export type RegistryCanonicalIdentity = RegistryCanonicalJson & Readonly<{
  sha256: string;
}>;

export type RegistryWireLineage =
  | 'snapshot-descriptor'
  | 'registry-index'
  | 'release-document';

export type RegistryCanonicalWireBytesFailure =
  | 'byte-limit-exceeded'
  | 'byte-length-mismatch'
  | 'invalid-utf8'
  | 'invalid-json'
  | 'duplicate-object-key'
  | 'non-canonical-json'
  | 'sha256-mismatch';

export class RegistryCanonicalWireBytesVerificationError extends Error {
  readonly code = 'REGISTRY_CANONICAL_WIRE_BYTES_INVALID' as const;

  constructor(
    readonly lineage: RegistryWireLineage,
    readonly reason: RegistryCanonicalWireBytesFailure,
    options?: ErrorOptions,
  ) {
    super(`Invalid ${lineage} canonical wire bytes: ${reason}`, options);
    this.name = 'RegistryCanonicalWireBytesVerificationError';
  }
}

export class UnsupportedRegistryWireSchemaVersionError extends TypeError {
  readonly code = 'REGISTRY_WIRE_SCHEMA_VERSION_UNSUPPORTED' as const;

  constructor(
    readonly lineage: RegistryWireLineage,
    readonly schemaVersion: number,
  ) {
    super(`Unsupported ${lineage} schema version: ${schemaVersion}`);
    this.name = 'UnsupportedRegistryWireSchemaVersionError';
  }
}

function addZodIssues(error: z.ZodError, context: z.RefinementCtx): void {
  for (const issue of error.issues) {
    context.addIssue({ ...issue, path: issue.path });
  }
}

/**
 * Makes strictness cover the complete cryptographic JSON tree, including
 * composed schemas that intentionally strip unknown keys at ordinary HTTP
 * boundaries. The canonical comparison prevents a member from silently
 * disappearing before it can be hashed or signed.
 */
export function createLosslessCanonicalWireSchema<Output>(
  schema: z.ZodType<Output>,
  options: Readonly<{ maxCanonicalByteLength?: number }> = {},
) {
  return z.unknown().transform((input, context): Output => {
    let sourceCanonicalJson: string;
    try {
      sourceCanonicalJson = requireCanonicalJson(input);
    } catch (error) {
      context.addIssue({
        code: 'custom',
        message: error instanceof Error
          ? error.message
          : 'Registry wire value must use the strict JSON data model',
      });
      return z.NEVER;
    }

    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      addZodIssues(parsed.error, context);
      return z.NEVER;
    }

    const parsedCanonicalJson = requireCanonicalJson(parsed.data);
    if (parsedCanonicalJson !== sourceCanonicalJson) {
      context.addIssue({
        code: 'custom',
        message: 'Registry wire decoding must preserve every JSON member',
      });
      return z.NEVER;
    }

    const maxCanonicalByteLength = options.maxCanonicalByteLength;
    if (
      maxCanonicalByteLength !== undefined
      && utf8Encoder.encode(sourceCanonicalJson).byteLength > maxCanonicalByteLength
    ) {
      context.addIssue({
        code: 'custom',
        message: `Registry canonical JSON exceeds ${maxCanonicalByteLength} bytes`,
      });
      return z.NEVER;
    }

    return parsed.data;
  });
}

export function decodeCurrentRegistryWire<Output>(
  lineage: UnsupportedRegistryWireSchemaVersionError['lineage'],
  currentSchemaVersion: number,
  schema: z.ZodType<Output>,
  input: unknown,
): Output {
  // Reject accessors, exotic prototypes, symbols, and other non-JSON values
  // before the version probe can observe user-controlled object properties.
  requireCanonicalJson(input);
  const version = z.object({
    schemaVersion: z.number().int().positive(),
  }).safeParse(input);
  if (version.success && version.data.schemaVersion !== currentSchemaVersion) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      lineage,
      version.data.schemaVersion,
    );
  }
  return schema.parse(input);
}

function createRegistryCanonicalJsonView(
  canonicalJson: string,
  stableBytes: Uint8Array,
): RegistryCanonicalJson {
  return Object.freeze({
    canonicalJson,
    get bytes() {
      return Uint8Array.from(stableBytes);
    },
    byteLength: stableBytes.byteLength,
  });
}

function createRegistryCanonicalIdentityView(
  canonicalJson: string,
  stableBytes: Uint8Array,
  sha256: string,
): RegistryCanonicalIdentity {
  return Object.freeze({
    canonicalJson,
    get bytes() {
      return Uint8Array.from(stableBytes);
    },
    byteLength: stableBytes.byteLength,
    sha256,
  });
}

function encodeRegistryCanonicalJsonInternal<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
) {
  const canonicalJson = requireCanonicalJson(schema.parse(input));
  return {
    canonicalJson,
    stableBytes: utf8Encoder.encode(canonicalJson),
  } as const;
}

export function encodeRegistryCanonicalJson<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): RegistryCanonicalJson {
  const { canonicalJson, stableBytes } = encodeRegistryCanonicalJsonInternal(
    schema,
    input,
  );
  return createRegistryCanonicalJsonView(canonicalJson, stableBytes);
}

export async function identifyRegistryCanonicalJson<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  const { canonicalJson, stableBytes } = encodeRegistryCanonicalJsonInternal(
    schema,
    input,
  );
  const sha256 = await computeRegistrySha256Hex(stableBytes);
  return createRegistryCanonicalIdentityView(canonicalJson, stableBytes, sha256);
}

type RegistryCanonicalWireBytesVerificationBaseOptions = Readonly<{
  lineage: RegistryWireLineage;
  bytes: Uint8Array;
  maxCanonicalByteLength: number;
  expectedIdentity?: Readonly<{
    byteLength: number;
    sha256: string;
  }>;
}>;

export type RegistryCanonicalWireBytesVerificationOptions<Output> =
  RegistryCanonicalWireBytesVerificationBaseOptions & Readonly<{
    currentSchemaVersion: number;
    schema: z.ZodType<Output>;
  }>;

export type RegistryVersionedCanonicalWireBytesVerificationOptions<
  Version extends number,
  Current,
> = RegistryCanonicalWireBytesVerificationBaseOptions & Readonly<{
  decode: (input: unknown) => Readonly<{
    sourceSchemaVersion: Version;
    current: Current;
  }>;
}>;

export type VerifiedRegistryCanonicalWireBytes<Output> = Readonly<{
  wire: Output;
  identity: RegistryCanonicalIdentity;
}>;

export type VerifiedRegistryVersionedCanonicalWireBytes<
  Version extends number,
  Current,
> = Readonly<{
  sourceSchemaVersion: Version;
  current: Current;
  identity: RegistryCanonicalIdentity;
}>;

type VerifiedRegistryCanonicalJsonInput = Readonly<{
  input: unknown;
  identity: RegistryCanonicalIdentity;
}>;

class DuplicateRegistryJsonObjectKeyError extends SyntaxError {}

function assertUniqueRegistryJsonObjectKeys(
  text: string,
  lineage: RegistryWireLineage,
): void {
  const containers: Array<Set<string> | null> = [];
  const visitor: JSONVisitor = {
    onObjectBegin() {
      containers.push(new Set());
    },
    onObjectProperty(property) {
      const properties = containers.at(-1);
      if (!(properties instanceof Set)) {
        throw new RegistryCanonicalWireBytesVerificationError(
          lineage,
          'invalid-json',
        );
      }
      if (properties.has(property)) {
        throw new DuplicateRegistryJsonObjectKeyError(property);
      }
      properties.add(property);
    },
    onObjectEnd() {
      containers.pop();
    },
    onArrayBegin() {
      containers.push(null);
    },
    onArrayEnd() {
      containers.pop();
    },
    onError(error) {
      throw new RegistryCanonicalWireBytesVerificationError(
        lineage,
        'invalid-json',
        { cause: error },
      );
    },
  };

  try {
    visit(text, visitor, {
      allowEmptyContent: false,
      allowTrailingComma: false,
      disallowComments: true,
    });
  } catch (error) {
    if (error instanceof RegistryCanonicalWireBytesVerificationError) throw error;
    if (error instanceof DuplicateRegistryJsonObjectKeyError) {
      throw new RegistryCanonicalWireBytesVerificationError(
        lineage,
        'duplicate-object-key',
        { cause: error },
      );
    }
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'invalid-json',
      { cause: error },
    );
  }
}

async function computeRegistrySha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

function deepFreezeRegistryWire<Output>(wire: Output): Output {
  const visited = new WeakSet<object>();
  const freeze = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || visited.has(value)) return;
    visited.add(value);
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(wire);
  return wire;
}

function assertExpectedRegistryCanonicalIdentity(
  expectedIdentity: RegistryCanonicalWireBytesVerificationBaseOptions['expectedIdentity'],
): void {
  if (expectedIdentity === undefined) return;
  if (
    !Number.isSafeInteger(expectedIdentity.byteLength)
    || expectedIdentity.byteLength < 1
    || !/^[0-9a-f]{64}$/u.test(expectedIdentity.sha256)
  ) {
    throw new TypeError('Expected Registry wire identity must be canonical');
  }
}

function registryBytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength
    && left.every((byte, index) => byte === right[index]);
}

async function verifyRegistryCanonicalJsonInput(
  options: RegistryCanonicalWireBytesVerificationBaseOptions,
): Promise<VerifiedRegistryCanonicalJsonInput> {
  const {
    lineage,
    bytes,
    maxCanonicalByteLength,
    expectedIdentity,
  } = options;
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Registry wire bytes must be a Uint8Array');
  }
  const stableBytes = Uint8Array.from(bytes);
  if (!Number.isSafeInteger(maxCanonicalByteLength) || maxCanonicalByteLength < 1) {
    throw new TypeError('Registry wire byte limit must be a positive safe integer');
  }
  assertExpectedRegistryCanonicalIdentity(expectedIdentity);
  if (stableBytes.byteLength > maxCanonicalByteLength) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'byte-limit-exceeded',
    );
  }
  if (expectedIdentity && stableBytes.byteLength !== expectedIdentity.byteLength) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'byte-length-mismatch',
    );
  }

  const sha256 = await computeRegistrySha256Hex(stableBytes);
  if (expectedIdentity && sha256 !== expectedIdentity.sha256) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'sha256-mismatch',
    );
  }

  let text: string;
  try {
    text = utf8Decoder.decode(stableBytes);
  } catch (error) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'invalid-utf8',
      { cause: error },
    );
  }
  assertUniqueRegistryJsonObjectKeys(text, lineage);

  let input: unknown;
  try {
    input = JSON.parse(text) as unknown;
  } catch (error) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'invalid-json',
      { cause: error },
    );
  }
  const jsonInput = z.json().parse(input);

  let canonicalJson: string;
  try {
    canonicalJson = requireCanonicalJson(jsonInput);
  } catch (error) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
      { cause: error },
    );
  }
  if (canonicalJson !== text) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
    );
  }
  const canonicalBytes = utf8Encoder.encode(canonicalJson);
  if (!registryBytesEqual(canonicalBytes, stableBytes)) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
    );
  }
  return Object.freeze({
    input: jsonInput,
    identity: createRegistryCanonicalIdentityView(
      canonicalJson,
      stableBytes,
      sha256,
    ),
  });
}

/**
 * Validates the received representation before any Zod clone can erase wire
 * evidence, then decodes a lineage whose raw wire is already the current model.
 */
export async function verifyRegistryCanonicalWireBytes<Output>(
  options: RegistryCanonicalWireBytesVerificationOptions<Output>,
): Promise<VerifiedRegistryCanonicalWireBytes<Output>> {
  const verified = await verifyRegistryCanonicalJsonInput(options);
  const wire = deepFreezeRegistryWire(decodeCurrentRegistryWire(
    options.lineage,
    options.currentSchemaVersion,
    options.schema,
    verified.input,
  ));
  return Object.freeze({ wire, identity: verified.identity });
}

/**
 * Keeps immutable raw identity separate from the current in-memory model for a
 * lineage that supports historical wire versions.
 */
export async function verifyRegistryVersionedCanonicalWireBytes<
  Version extends number,
  Current,
>(
  options: RegistryVersionedCanonicalWireBytesVerificationOptions<Version, Current>,
): Promise<VerifiedRegistryVersionedCanonicalWireBytes<Version, Current>> {
  const verified = await verifyRegistryCanonicalJsonInput(options);
  const decoded = options.decode(verified.input);
  return Object.freeze({
    sourceSchemaVersion: decoded.sourceSchemaVersion,
    current: deepFreezeRegistryWire(decoded.current),
    identity: verified.identity,
  });
}
