import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { assertStrictJson, matchesCanonicalJsonText, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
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

type RegistryWireLineage =
  | 'snapshot-descriptor'
  | 'registry-index'
  | 'release-document'
  | 'opening-directory';

type RegistryCanonicalWireBytesFailure =
  | 'byte-limit-exceeded'
  | 'byte-length-mismatch'
  | 'invalid-utf8'
  | 'invalid-json'
  | 'duplicate-object-key'
  | 'non-canonical-json'
  | 'sha256-mismatch';

class RegistryCanonicalWireBytesVerificationError extends Error {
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
    options?: ErrorOptions,
  ) {
    super(`Unsupported ${lineage} schema version: ${schemaVersion}`, options);
    this.name = 'UnsupportedRegistryWireSchemaVersionError';
  }
}

const versionProbe = z.object({
  schemaVersion: z.number().int().positive(),
});

export function decodeCurrentRegistryWire<Output>(
  lineage: UnsupportedRegistryWireSchemaVersionError['lineage'],
  currentSchemaVersion: number,
  schema: z.ZodType<Output>,
  input: unknown,
): Output {
  // Reject accessors, exotic prototypes, symbols, and other non-JSON values
  // before the version probe can observe user-controlled object properties.
  assertStrictJson(input);
  return parseCurrentRegistryWire(lineage, currentSchemaVersion, schema, input);
}

function parseCurrentRegistryWire<Output>(
  lineage: RegistryWireLineage,
  currentSchemaVersion: number,
  schema: z.ZodType<Output>,
  input: unknown,
): Output {
  const version = versionProbe.safeParse(input);
  if (version.success && version.data.schemaVersion !== currentSchemaVersion) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      lineage,
      version.data.schemaVersion,
    );
  }
  return schema.parse(input);
}

// A view keeps only its canonical bytes; the text is decoded when read, so a
// retained Index does not also pin a second, UTF-16 copy of itself.
function createRegistryCanonicalJsonView(
  stableBytes: Uint8Array,
): RegistryCanonicalJson {
  return Object.freeze({
    get canonicalJson() {
      return utf8Decoder.decode(stableBytes);
    },
    get bytes() {
      return Uint8Array.from(stableBytes);
    },
    byteLength: stableBytes.byteLength,
  });
}

function createRegistryCanonicalIdentityView(
  stableBytes: Uint8Array,
  sha256: string,
): RegistryCanonicalIdentity {
  return Object.freeze({
    get canonicalJson() {
      return utf8Decoder.decode(stableBytes);
    },
    get bytes() {
      return Uint8Array.from(stableBytes);
    },
    byteLength: stableBytes.byteLength,
    sha256,
  });
}

function encodeRegistryCanonicalBytes<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): Uint8Array {
  return utf8Encoder.encode(requireCanonicalJson(schema.parse(input)));
}

export function encodeRegistryCanonicalJson<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): RegistryCanonicalJson {
  return createRegistryCanonicalJsonView(encodeRegistryCanonicalBytes(schema, input));
}

export async function identifyRegistryCanonicalJson<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  const stableBytes = encodeRegistryCanonicalBytes(schema, input);
  const sha256 = await digestSha256Hex(stableBytes);
  return createRegistryCanonicalIdentityView(stableBytes, sha256);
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

type RegistryCanonicalWireBytesVerificationOptions<Output> =
  RegistryCanonicalWireBytesVerificationBaseOptions & Readonly<{
    currentSchemaVersion: number;
    schema: z.ZodType<Output>;
  }>;

type RegistryVersionedCanonicalWireBytesVerificationOptions<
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

/**
 * Wire bytes whose length and SHA-256 are already checked. `decode` performs
 * every remaining check synchronously: a caller that shares settled results can
 * look them up after the only await and before any decode work starts.
 */
export type AuthenticatedRegistryWireBytes<Verified> = Readonly<{
  decode(): Verified;
}>;

type AuthenticatedRegistryWireIdentity = Readonly<{
  lineage: RegistryWireLineage;
  stableBytes: Uint8Array;
  sha256: string;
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

async function authenticateRegistryWireIdentity(
  options: RegistryCanonicalWireBytesVerificationBaseOptions,
): Promise<AuthenticatedRegistryWireIdentity> {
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

  const sha256 = await digestSha256Hex(stableBytes);
  if (expectedIdentity && sha256 !== expectedIdentity.sha256) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'sha256-mismatch',
    );
  }
  return Object.freeze({ lineage, stableBytes, sha256 });
}

// JSON.parse preserves member insertion order except for integer keys. If its
// enumerated order is already JCS order, the native serializer emits the same
// bytes. A surrogate escape needs the full Unicode check (raw UTF-8 was fatal).
function canStringifyCanonical(value: unknown): boolean {
  // Compare long bodies in chunks instead of serializing another complete document.
  if (typeof value === 'string') return value.length <= 16 * 1024;
  if (typeof value === 'number') return Number.isFinite(value);
  if (value === null || typeof value !== 'object') return true;
  if (Array.isArray(value)) {
    for (const item of value) if (!canStringifyCanonical(item)) return false;
  } else {
    const record = value as Record<string, unknown>;
    let previous = '';
    for (const key of Object.keys(record)) {
      if (previous > key || !canStringifyCanonical(record[key])) return false;
      previous = key;
    }
  }
  return true;
}

function decodeRegistryCanonicalJsonInput(
  { lineage, stableBytes, sha256 }: AuthenticatedRegistryWireIdentity,
): VerifiedRegistryCanonicalJsonInput {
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
  // Text equal to its own canonical form has no duplicate object key: the
  // canonical form keeps one member per key. The key scan therefore runs only
  // to classify a rejected text, which it does exactly as when it ran first.
  let input: unknown;
  try {
    input = JSON.parse(text) as unknown;
  } catch (error) {
    assertUniqueRegistryJsonObjectKeys(text, lineage);
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'invalid-json',
      { cause: error },
    );
  }
  let matches: boolean;
  try {
    matches = !/\\u[dD][89a-fA-F]/u.test(text)
      && !Object.getOwnPropertyDescriptor(Object.prototype, 'toJSON')
      && !Object.getOwnPropertyDescriptor(Array.prototype, 'toJSON')
      && canStringifyCanonical(input)
      ? JSON.stringify(input) === text
      : matchesCanonicalJsonText(input, text);
  } catch (error) {
    assertUniqueRegistryJsonObjectKeys(text, lineage);
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
      { cause: error },
    );
  }
  if (!matches) {
    assertUniqueRegistryJsonObjectKeys(text, lineage);
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
    );
  }
  // The fatal decoder round-trips every other valid UTF-8 byte sequence, so
  // equal text leaves a stripped byte order mark as the only difference.
  if (stableBytes[0] === 0xef && stableBytes[1] === 0xbb && stableBytes[2] === 0xbf) {
    throw new RegistryCanonicalWireBytesVerificationError(
      lineage,
      'non-canonical-json',
    );
  }
  return Object.freeze({
    input,
    identity: createRegistryCanonicalIdentityView(stableBytes, sha256),
  });
}

/**
 * Validates the received representation before any Zod clone can erase wire
 * evidence, then decodes a lineage whose raw wire is already the current model.
 */
export async function authenticateRegistryCanonicalWireBytes<Output>(
  options: RegistryCanonicalWireBytesVerificationOptions<Output>,
): Promise<AuthenticatedRegistryWireBytes<VerifiedRegistryCanonicalWireBytes<Output>>> {
  const authenticated = await authenticateRegistryWireIdentity(options);
  return Object.freeze({
    decode() {
      const verified = decodeRegistryCanonicalJsonInput(authenticated);
      const wire = deepFreeze(parseCurrentRegistryWire(
        options.lineage,
        options.currentSchemaVersion,
        options.schema,
        verified.input,
      ));
      return Object.freeze({ wire, identity: verified.identity });
    },
  });
}

export async function verifyRegistryCanonicalWireBytes<Output>(
  options: RegistryCanonicalWireBytesVerificationOptions<Output>,
): Promise<VerifiedRegistryCanonicalWireBytes<Output>> {
  return (await authenticateRegistryCanonicalWireBytes(options)).decode();
}

/**
 * Keeps immutable raw identity separate from the current in-memory model for a
 * lineage that supports historical wire versions.
 */
export async function authenticateRegistryVersionedCanonicalWireBytes<
  Version extends number,
  Current,
>(
  options: RegistryVersionedCanonicalWireBytesVerificationOptions<Version, Current>,
): Promise<AuthenticatedRegistryWireBytes<VerifiedRegistryVersionedCanonicalWireBytes<Version, Current>>> {
  const authenticated = await authenticateRegistryWireIdentity(options);
  return Object.freeze({
    decode() {
      const verified = decodeRegistryCanonicalJsonInput(authenticated);
      const decoded = options.decode(verified.input);
      return Object.freeze({
        sourceSchemaVersion: decoded.sourceSchemaVersion,
        current: deepFreeze(decoded.current),
        identity: verified.identity,
      });
    },
  });
}

export async function verifyRegistryVersionedCanonicalWireBytes<
  Version extends number,
  Current,
>(
  options: RegistryVersionedCanonicalWireBytesVerificationOptions<Version, Current>,
): Promise<VerifiedRegistryVersionedCanonicalWireBytes<Version, Current>> {
  return (await authenticateRegistryVersionedCanonicalWireBytes(options)).decode();
}
