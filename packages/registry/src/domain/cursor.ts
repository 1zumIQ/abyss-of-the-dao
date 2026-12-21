import { digestSha256Hex } from '@daoyuan/crypto/sha256';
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

function sha256(value: string): Effect.Effect<string, unknown> {
  return Effect.tryPromise({ try: () => digestSha256Hex(utf8Encoder.encode(value)), catch: (cause) => cause });
}

/**
 * Makes anything a cursor operation raises, thrown or failed, the cursor's
 * own error: a registry error stays as it is, the rest becomes `code` with
 * the original as its cause.
 */
function cursorFailure(code: 'INVALID_CURSOR', message: string, keep: (error: WorkshopRegistryError) => boolean) {
  return <A, E>(self: Effect.Effect<A, E>): Effect.Effect<A, WorkshopRegistryError> => self.pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => (
      error instanceof WorkshopRegistryError && keep(error)
        ? error
        : new WorkshopRegistryError(code, message, { cause: error })
    )),
  );
}

const anyRegistryError = () => true;
const queryMismatch = (error: WorkshopRegistryError) => error.code === 'CURSOR_QUERY_MISMATCH';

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

export const fingerprintPackageListQuery = Effect.fn('registry.cursor.fingerprint-package-list')(function* (
  input: PackageListCursorScopeInputV1,
): Effect.fn.Return<string, unknown> {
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
}, Effect.catchDefect(Effect.fail));

export const encodePackageListCursor = Effect.fn('registry.cursor.encode-package-list')(function* (
  position: PackageListCursorPositionV1,
  query: PackageListCursorScopeInputV1,
): Effect.fn.Return<string, unknown> {
  const parsedPosition = packageListCursorPositionSchemaV1.parse(position);
  const envelope = packageListCursorCodec.encode({
    ...parsedPosition,
    queryFingerprint: yield* fingerprintPackageListQuery(query),
  });
  return encodeCursorEnvelope(envelope);
}, cursorFailure('INVALID_CURSOR', 'The registry cursor could not be encoded', anyRegistryError));

export const decodePackageListCursor = Effect.fn('registry.cursor.decode-package-list')(function* (
  value: string,
  query: PackageListCursorScopeInputV1,
): Effect.fn.Return<PackageListCursorPositionV1, unknown> {
  const decoded = packageListCursorCodec.decode(decodeCursorEnvelope(value)).data;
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
}, cursorFailure('INVALID_CURSOR', 'The registry cursor is invalid', queryMismatch));

export const fingerprintRegistryTargetsQuery = Effect.fn('registry.cursor.fingerprint-targets')(function* (
  input: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<string, unknown> {
  const scope = registryTargetsCursorScopeSchemaV1.parse(input);
  return yield* sha256(requireCanonicalJson({
    schemaVersion: RegistryTargetsCursorSchemaVersion,
    query: scope.query,
  }));
}, Effect.catchDefect(Effect.fail));

export const encodeRegistryTargetsCursor = Effect.fn('registry.cursor.encode-targets')(function* (
  position: RegistryTargetsCursorPositionV1,
  query: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<string, unknown> {
  const parsedPosition = registryTargetsCursorPositionSchemaV1.parse(position);
  return encodeCursorEnvelope(registryTargetsCursorCodec.encode({
    ...parsedPosition,
    queryFingerprint: yield* fingerprintRegistryTargetsQuery(query),
  }));
}, cursorFailure('INVALID_CURSOR', 'The registry target cursor could not be encoded', anyRegistryError));

export const decodeRegistryTargetsCursor = Effect.fn('registry.cursor.decode-targets')(function* (
  value: string,
  query: RegistryTargetsCursorScopeInputV1,
): Effect.fn.Return<RegistryTargetsCursorPositionV1, unknown> {
  const decoded = registryTargetsCursorCodec.decode(decodeCursorEnvelope(value)).data;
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
}, cursorFailure('INVALID_CURSOR', 'The registry target cursor is invalid', queryMismatch));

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
