import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { decodeCanonicalBase64Url, encodeBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { resolutionNodeIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';

import {
  MAX_REGISTRY_CURSOR_CHARS,
  opaqueRegistryCursorSchemaV1,
  packageListQueryScopeSchemaV1,
  registryTargetSearchQuerySchemaV1,
} from './contracts';
import { WorkshopRegistryError } from './errors';

const PackageListCursorSchemaVersion = 1 as const;
const RegistryTargetsCursorSchemaVersion = 1 as const;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});
const cursorJsonRootSchema = z.record(z.string(), z.json());

const packageListCursorPositionSchemaV1 = z.strictObject({
  latestPublishedAt: z.iso.datetime({ offset: true }),
  packageId: packageIdSchemaV1,
});

const packageListCursorScopeSchemaV1 = z.object({
  ...packageListQueryScopeSchemaV1.shape,
  publisherId: publisherIdSchema.nullable().default(null),
});

const packageListCursorDataSchemaV1 = z.object({
  ...packageListCursorPositionSchemaV1.shape,
  queryFingerprint: sha256Schema,
});

export const packageListCursorCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: PackageListCursorSchemaVersion,
  dataSchema: packageListCursorDataSchemaV1,
});

/**
 * A position is a binary target-ID key, not a target. A cursor minted while
 * card components were targets still continues in order after its key, so
 * the cursor needs no new version for the single core.
 */
const registryTargetsCursorPositionSchemaV1 = z.strictObject({
  targetId: resolutionNodeIdSchemaV1,
});

const registryTargetsCursorScopeSchemaV1 = z.object({
  query: registryTargetSearchQuerySchemaV1,
});

const registryTargetsCursorDataSchemaV1 = z.object({
  ...registryTargetsCursorPositionSchemaV1.shape,
  queryFingerprint: sha256Schema,
});

export const registryTargetsCursorCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: RegistryTargetsCursorSchemaVersion,
  dataSchema: registryTargetsCursorDataSchemaV1,
});

/**
 * The platform could not digest a query for its cursor fingerprint. This is an
 * outage of the Registry, not the client's cursor: it answers as the Registry
 * being unavailable, with the platform's failure as `cause`.
 */
export class RegistryCursorDigestFailed extends Data.TaggedError('RegistryCursorDigestFailed')<{
  readonly cause: unknown;
}> {}

function sha256(value: string): Effect.Effect<string, RegistryCursorDigestFailed> {
  return Effect.tryPromise({
    try: () => digestSha256Hex(utf8Encoder.encode(value)),
    catch: (cause) => new RegistryCursorDigestFailed({ cause }),
  });
}

/**
 * Reads what a client sent as a cursor: its Base64URL, UTF-8, JSON and
 * envelope. Anything that cannot be read is that client's invalid cursor, with
 * the reason as `cause`; the server's own steps around it are not.
 */
function readClientCursor<A>(read: () => A, message: string): Effect.Effect<A, WorkshopRegistryError> {
  return Effect.try({
    try: read,
    catch: (cause) => new WorkshopRegistryError('INVALID_CURSOR', message, { cause }),
  });
}

function encodeCursorEnvelope(envelope: unknown): string {
  const encoded = encodeBase64Url(utf8Encoder.encode(requireCanonicalJson(envelope)));
  if (encoded.length > MAX_REGISTRY_CURSOR_CHARS) {
    throw new TypeError('Registry cursor exceeds its encoded size limit');
  }
  return opaqueRegistryCursorSchemaV1.parse(encoded);
}

function decodeCursorEnvelope(value: string): unknown {
  const encoded = opaqueRegistryCursorSchemaV1.parse(value);
  const bytes = decodeCanonicalBase64Url(encoded);
  if (bytes === null) {
    throw new TypeError('Registry cursor Base64URL is not canonical');
  }

  const json = utf8Decoder.decode(bytes);
  const raw = cursorJsonRootSchema.parse(JSON.parse(json));
  if (requireCanonicalJson(raw) !== json) {
    throw new TypeError('Registry cursor JSON is not canonical');
  }
  return raw;
}

// Adjacent pages normally share a scope. Retain only the last validated scope
// and its digest, independently of the position carried in each cursor.
let lastListScope: { scope: PackageListCursorScopeInputV1; fingerprint: string } | undefined;

/**
 * The fingerprint of a package-list query, which binds its cursors to it. The
 * query is the route's validated input, so a scope that does not parse is a
 * defect.
 */
export const fingerprintPackageListQuery = Effect.fn('registry.cursor.fingerprint-package-list')(function* (
  input: PackageListCursorScopeInputV1,
): Effect.fn.Return<string, RegistryCursorDigestFailed> {
  const scope = packageListCursorScopeSchemaV1.parse(input);
  if (lastListScope && lastListScope.scope.query === scope.query && lastListScope.scope.type === scope.type
    && lastListScope.scope.tag === scope.tag && lastListScope.scope.publisherId === scope.publisherId) {
    return lastListScope.fingerprint;
  }
  const fingerprint = yield* sha256(requireCanonicalJson({
    schemaVersion: PackageListCursorSchemaVersion,
    query: scope.query,
    type: scope.type,
    tag: scope.tag,
    publisherId: scope.publisherId,
  }));
  lastListScope = { scope, fingerprint };
  return fingerprint;
});

/** Mints the next page's cursor. The server encodes its own position, so a failure here is never the client's. */
export const encodePackageListCursor = Effect.fn('registry.cursor.encode-package-list')(function* (
  position: PackageListCursorPositionV1,
  query: PackageListCursorScopeInputV1,
): Effect.fn.Return<string, RegistryCursorDigestFailed> {
  const parsedPosition = packageListCursorPositionSchemaV1.parse(position);
  const envelope = packageListCursorCodec.encode({
    ...parsedPosition,
    queryFingerprint: yield* fingerprintPackageListQuery(query),
  });
  return encodeCursorEnvelope(envelope);
});

/**
 * Reads a client's package-list cursor: one it cannot read is `INVALID_CURSOR`
 * and one minted for another query is `CURSOR_QUERY_MISMATCH`; the server's
 * own failures keep their kind.
 */
export const decodePackageListCursor = Effect.fn('registry.cursor.decode-package-list')(function* (
  value: string,
  query: PackageListCursorScopeInputV1,
): Effect.fn.Return<PackageListCursorPositionV1, WorkshopRegistryError | RegistryCursorDigestFailed> {
  const decoded = yield* readClientCursor(
    () => packageListCursorCodec.decode(decodeCursorEnvelope(value)).data,
    'The registry cursor is invalid',
  );
  const expectedFingerprint = yield* fingerprintPackageListQuery(query);
  if (decoded.queryFingerprint !== expectedFingerprint) {
    return yield* Effect.fail(new WorkshopRegistryError(
      'CURSOR_QUERY_MISMATCH',
      'The registry cursor does not belong to this package query',
    ));
  }
  return packageListCursorPositionSchemaV1.parse({
    latestPublishedAt: decoded.latestPublishedAt,
    packageId: decoded.packageId,
  });
});

/** The fingerprint of a target search, which binds its cursors to it. */
export const fingerprintRegistryTargetsQuery = Effect.fn('registry.cursor.fingerprint-targets')(function* (
  input: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<string, RegistryCursorDigestFailed> {
  const scope = registryTargetsCursorScopeSchemaV1.parse(input);
  return yield* sha256(requireCanonicalJson({
    schemaVersion: RegistryTargetsCursorSchemaVersion,
    query: scope.query,
  }));
});

/** Mints the next target page's cursor; a failure here is never the client's. */
export const encodeRegistryTargetsCursor = Effect.fn('registry.cursor.encode-targets')(function* (
  position: RegistryTargetsCursorPositionV1,
  query: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<string, RegistryCursorDigestFailed> {
  const parsedPosition = registryTargetsCursorPositionSchemaV1.parse(position);
  return encodeCursorEnvelope(registryTargetsCursorCodec.encode({
    ...parsedPosition,
    queryFingerprint: yield* fingerprintRegistryTargetsQuery(query),
  }));
});

/** Reads a client's target cursor, as `decodePackageListCursor` reads a package-list cursor. */
export const decodeRegistryTargetsCursor = Effect.fn('registry.cursor.decode-targets')(function* (
  value: string,
  query: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<RegistryTargetsCursorPositionV1, WorkshopRegistryError | RegistryCursorDigestFailed> {
  const decoded = yield* readClientCursor(
    () => registryTargetsCursorCodec.decode(decodeCursorEnvelope(value)).data,
    'The registry target cursor is invalid',
  );
  const expectedFingerprint = yield* fingerprintRegistryTargetsQuery(query);
  if (decoded.queryFingerprint !== expectedFingerprint) {
    return yield* Effect.fail(new WorkshopRegistryError(
      'CURSOR_QUERY_MISMATCH',
      'The registry target cursor does not belong to this query',
    ));
  }
  return registryTargetsCursorPositionSchemaV1.parse({
    targetId: decoded.targetId,
  });
});

type PackageListCursorPositionV1 = z.infer<
  typeof packageListCursorPositionSchemaV1
>;
type PackageListCursorScopeInputV1 = z.input<
  typeof packageListCursorScopeSchemaV1
>;
type RegistryTargetsCursorPositionV1 = z.infer<
  typeof registryTargetsCursorPositionSchemaV1
>;
type RegistryTargetsCursorScopeInputV1 = z.input<
  typeof registryTargetsCursorScopeSchemaV1
>;
