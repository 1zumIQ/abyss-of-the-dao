import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { publisherIdSchema } from '@/modules/content/domain';
import { sha256Schema } from '@/modules/content/domain';
import {
  packageIdSchemaV1,
  resolutionNodeIdSchemaV1,
} from '@/modules/resolution/domain/contracts';

import {
  MAX_REGISTRY_CURSOR_CHARS,
  opaqueRegistryCursorSchemaV1,
  packageListQueryScopeSchemaV1,
  registryTargetSearchQuerySchemaV1,
} from './contracts';
import { WorkshopRegistryError } from './errors';

export const PackageListCursorSchemaVersion = 1 as const;
export const RegistryTargetsCursorSchemaVersion = 1 as const;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});
const cursorJsonRootSchema = z.record(z.string(), z.json());

export const packageListCursorPositionSchemaV1 = z.strictObject({
  latestPublishedAt: z.iso.datetime({ offset: true }),
  packageId: packageIdSchemaV1,
});

export const packageListCursorScopeSchemaV1 = z.object({
  ...packageListQueryScopeSchemaV1.shape,
  publisherId: publisherIdSchema.nullable().default(null),
});

export const packageListCursorDataSchemaV1 = z.object({
  ...packageListCursorPositionSchemaV1.shape,
  queryFingerprint: sha256Schema,
});

export const packageListCursorEnvelopeSchemaV1 = createEnvelopeSchema(
  PackageListCursorSchemaVersion,
  packageListCursorDataSchemaV1,
);

export const packageListCursorCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageListCursorSchemaVersion,
  dataSchema: packageListCursorDataSchemaV1,
  persistedSchema: packageListCursorEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const registryTargetsCursorPositionSchemaV1 = z.strictObject({
  targetId: resolutionNodeIdSchemaV1,
});

export const registryTargetsCursorScopeSchemaV1 = z.object({
  query: registryTargetSearchQuerySchemaV1,
});

export const registryTargetsCursorDataSchemaV1 = z.object({
  ...registryTargetsCursorPositionSchemaV1.shape,
  queryFingerprint: sha256Schema,
});

export const registryTargetsCursorEnvelopeSchemaV1 = createEnvelopeSchema(
  RegistryTargetsCursorSchemaVersion,
  registryTargetsCursorDataSchemaV1,
);

export const registryTargetsCursorCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistryTargetsCursorSchemaVersion,
  dataSchema: registryTargetsCursorDataSchemaV1,
  persistedSchema: registryTargetsCursorEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', utf8Encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('');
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
  const bytes = decodeBase64Url(encoded);
  if (encodeBase64Url(bytes) !== encoded) {
    throw new TypeError('Registry cursor Base64URL is not canonical');
  }

  const json = utf8Decoder.decode(bytes);
  const raw = cursorJsonRootSchema.parse(JSON.parse(json));
  if (requireCanonicalJson(raw) !== json) {
    throw new TypeError('Registry cursor JSON is not canonical');
  }
  return raw;
}

export async function fingerprintPackageListQuery(
  input: PackageListCursorScopeInputV1,
): Promise<string> {
  const scope = packageListCursorScopeSchemaV1.parse(input);
  return sha256(requireCanonicalJson({
    schemaVersion: PackageListCursorSchemaVersion,
    query: scope.query,
    type: scope.type,
    tag: scope.tag,
    publisherId: scope.publisherId,
  }));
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

export type PackageListCursorPositionV1 = z.infer<
  typeof packageListCursorPositionSchemaV1
>;
export type PackageListCursorDataV1 = z.infer<typeof packageListCursorDataSchemaV1>;
export type PackageListCursorScopeInputV1 = z.input<
  typeof packageListCursorScopeSchemaV1
>;
export type RegistryTargetsCursorPositionV1 = z.infer<
  typeof registryTargetsCursorPositionSchemaV1
>;
export type RegistryTargetsCursorDataV1 = z.infer<
  typeof registryTargetsCursorDataSchemaV1
>;
export type RegistryTargetsCursorScopeInputV1 = z.input<
  typeof registryTargetsCursorScopeSchemaV1
>;
