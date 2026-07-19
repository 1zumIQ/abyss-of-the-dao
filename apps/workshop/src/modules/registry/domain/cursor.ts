import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { sha256Schema } from '@/modules/content/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';

import {
  MAX_REGISTRY_CURSOR_CHARS,
  opaqueRegistryCursorSchemaV1,
  packageListQueryScopeSchemaV1,
  type PackageListQueryScopeInputV1,
} from './contracts';
import { WorkshopRegistryError } from './errors';

export const PackageListCursorSchemaVersion = 1 as const;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});

export const packageListCursorPositionSchemaV1 = z.strictObject({
  latestPublishedAt: z.iso.datetime({ offset: true }),
  packageId: packageIdSchemaV1,
});

export const packageListCursorDataSchemaV1 = z.strictObject({
  ...packageListCursorPositionSchemaV1.shape,
  queryFingerprint: sha256Schema,
});

export const packageListCursorEnvelopeSchemaV1 = createEnvelopeSchema(
  PackageListCursorSchemaVersion,
  packageListCursorDataSchemaV1,
).strict();

export const packageListCursorCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageListCursorSchemaVersion,
  dataSchema: packageListCursorDataSchemaV1,
  persistedSchema: packageListCursorEnvelopeSchemaV1,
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

export async function fingerprintPackageListQuery(
  input: PackageListQueryScopeInputV1,
): Promise<string> {
  const scope = packageListQueryScopeSchemaV1.parse(input);
  return sha256(requireCanonicalJson({
    schemaVersion: PackageListCursorSchemaVersion,
    query: scope.query,
    type: scope.type,
  }));
}

export async function encodePackageListCursor(
  position: PackageListCursorPositionV1,
  query: PackageListQueryScopeInputV1,
): Promise<string> {
  try {
    const parsedPosition = packageListCursorPositionSchemaV1.parse(position);
    const envelope = packageListCursorCodec.encode({
      ...parsedPosition,
      queryFingerprint: await fingerprintPackageListQuery(query),
    });
    const encoded = encodeBase64Url(utf8Encoder.encode(requireCanonicalJson(envelope)));
    if (encoded.length > MAX_REGISTRY_CURSOR_CHARS) {
      throw new TypeError('Registry cursor exceeds its encoded size limit');
    }
    return opaqueRegistryCursorSchemaV1.parse(encoded);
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
  query: PackageListQueryScopeInputV1,
): Promise<PackageListCursorPositionV1> {
  try {
    const encoded = opaqueRegistryCursorSchemaV1.parse(value);
    const bytes = decodeBase64Url(encoded);
    if (encodeBase64Url(bytes) !== encoded) {
      throw new TypeError('Registry cursor Base64URL is not canonical');
    }

    const json = utf8Decoder.decode(bytes);
    const raw = JSON.parse(json) as unknown;
    const persisted = packageListCursorEnvelopeSchemaV1.parse(raw);
    if (requireCanonicalJson(persisted) !== json) {
      throw new TypeError('Registry cursor JSON is not canonical');
    }

    const decoded = packageListCursorCodec.decode(persisted).data;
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

export type PackageListCursorPositionV1 = z.infer<
  typeof packageListCursorPositionSchemaV1
>;
export type PackageListCursorDataV1 = z.infer<typeof packageListCursorDataSchemaV1>;
