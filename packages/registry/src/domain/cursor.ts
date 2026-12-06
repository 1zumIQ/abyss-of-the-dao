import { digestSha256Hex } from '@daoyuan/crypto/sha256';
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

function sha256(value: string): Promise<string> {
  return digestSha256Hex(utf8Encoder.encode(value));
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

export async function fingerprintPackageListQuery(
  input: PackageListCursorScopeInputV1,
): Promise<string> {
  const scope = packageListCursorScopeSchemaV1.parse(input);
  if (lastListScope && lastListScope.scope.query === scope.query && lastListScope.scope.type === scope.type
    && lastListScope.scope.tag === scope.tag && lastListScope.scope.publisherId === scope.publisherId) {
    return lastListScope.fingerprint;
  }
  const fingerprint = await sha256(requireCanonicalJson({
    schemaVersion: PackageListCursorSchemaVersion,
    query: scope.query,
    type: scope.type,
    tag: scope.tag,
    publisherId: scope.publisherId,
  }));
  lastListScope = { scope, fingerprint };
  return fingerprint;
}

export async function encodePackageListCursor(
  position: PackageListCursorPositionV1,
  query: PackageListCursorScopeInputV1,
): Promise<string> {
  try {
    const parsedPosition = packageListCursorPositionSchemaV1.parse(position);
    const envelope = packageListCursorCodec.encode({
      ...parsedPosition,
      queryFingerprint: await fingerprintPackageListQuery(query),
    });
    return encodeCursorEnvelope(envelope);
  } catch (error) {
    if (error instanceof WorkshopRegistryError) throw error;
    throw new WorkshopRegistryError(
      'INVALID_CURSOR',
      'The registry cursor could not be encoded',
      { cause: error },
    );
  }
}

export async function decodePackageListCursor(
  value: string,
  query: PackageListCursorScopeInputV1,
): Promise<PackageListCursorPositionV1> {
  try {
    const decoded = packageListCursorCodec.decode(decodeCursorEnvelope(value)).data;
    const expectedFingerprint = await fingerprintPackageListQuery(query);
    if (decoded.queryFingerprint !== expectedFingerprint) {
      throw new WorkshopRegistryError(
        'CURSOR_QUERY_MISMATCH',
        'The registry cursor does not belong to this package query',
      );
    }
    return packageListCursorPositionSchemaV1.parse({
      latestPublishedAt: decoded.latestPublishedAt,
      packageId: decoded.packageId,
    });
  } catch (error) {
    if (
      error instanceof WorkshopRegistryError
      && error.code === 'CURSOR_QUERY_MISMATCH'
    ) {
      throw error;
    }
    throw new WorkshopRegistryError(
      'INVALID_CURSOR',
      'The registry cursor is invalid',
      { cause: error },
    );
  }
}

export async function fingerprintRegistryTargetsQuery(
  input: RegistryTargetsCursorScopeInputV1,
): Promise<string> {
  const scope = registryTargetsCursorScopeSchemaV1.parse(input);
  return sha256(requireCanonicalJson({
    schemaVersion: RegistryTargetsCursorSchemaVersion,
    query: scope.query,
  }));
}

export async function encodeRegistryTargetsCursor(
  position: RegistryTargetsCursorPositionV1,
  query: RegistryTargetsCursorScopeInputV1,
): Promise<string> {
  try {
    const parsedPosition = registryTargetsCursorPositionSchemaV1.parse(position);
    return encodeCursorEnvelope(registryTargetsCursorCodec.encode({
      ...parsedPosition,
      queryFingerprint: await fingerprintRegistryTargetsQuery(query),
    }));
  } catch (error) {
    if (error instanceof WorkshopRegistryError) throw error;
    throw new WorkshopRegistryError(
      'INVALID_CURSOR',
      'The registry target cursor could not be encoded',
      { cause: error },
    );
  }
}

export async function decodeRegistryTargetsCursor(
  value: string,
  query: RegistryTargetsCursorScopeInputV1,
): Promise<RegistryTargetsCursorPositionV1> {
  try {
    const decoded = registryTargetsCursorCodec.decode(decodeCursorEnvelope(value)).data;
    const expectedFingerprint = await fingerprintRegistryTargetsQuery(query);
    if (decoded.queryFingerprint !== expectedFingerprint) {
      throw new WorkshopRegistryError(
        'CURSOR_QUERY_MISMATCH',
        'The registry target cursor does not belong to this query',
      );
    }
    return registryTargetsCursorPositionSchemaV1.parse({
      targetId: decoded.targetId,
    });
  } catch (error) {
    if (
      error instanceof WorkshopRegistryError
      && error.code === 'CURSOR_QUERY_MISMATCH'
    ) {
      throw error;
    }
    throw new WorkshopRegistryError(
      'INVALID_CURSOR',
      'The registry target cursor is invalid',
      { cause: error },
    );
  }
}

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
