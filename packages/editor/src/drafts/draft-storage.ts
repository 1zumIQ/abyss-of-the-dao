import 'server-only';

import { createHash } from 'node:crypto';

import {
  AuthoringDraftSchemaVersion,
  authoringDraftDataSchema,
  authoringDraftCodec,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

export type EncodedAuthoringDraft = Readonly<{
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  canonicalJson: string;
  contentHash: string;
  payloadBytes: number;
}>;

export type DecodedAuthoringDraft = Readonly<{
  schemaVersion: typeof AuthoringDraftSchemaVersion;
  persistedSchemaVersion: 1 | 2 | 3 | 4;
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  data: AuthoringDraftData;
}>;

type PersistedAuthoringDraftIntegrity = Readonly<{
  contentHash: string;
  payloadBytes: number;
}>;

export class AuthoringDraftIntegrityError extends Error {
  constructor(readonly code: 'CONTENT_HASH_MISMATCH' | 'PAYLOAD_BYTES_MISMATCH', options?: ErrorOptions) {
    super(
      code === 'CONTENT_HASH_MISMATCH'
        ? 'Authoring Draft hash does not match its persisted envelope'
        : 'Authoring Draft byte length does not match its persisted envelope',
      options,
    );
    this.name = 'AuthoringDraftIntegrityError';
  }
}

export function decodeAuthoringDraftFromStorage(
  value: unknown,
  expected: PersistedAuthoringDraftIntegrity,
): DecodedAuthoringDraft {
  // Persistence identity belongs to the stored wire value. Verify it before
  // Zod strips unknown same-version additions.
  // TODO(canonical-integrity-dedup): this requireCanonicalJson → SHA-256 →
  // byteLength → module IntegrityError pattern is hand-rolled in at least five
  // persistence modules (draft-slice-storage, validation/server/canonical,
  // review/server/canonical, publication/object-storage) with divergent error
  // taxonomies. Consolidate into one shared verifyCanonicalBytes helper.
  const canonicalJson = requireCanonicalJson(value);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  const contentHash = createHash('sha256').update(bytes).digest('hex');
  if (contentHash !== expected.contentHash) {
    throw new AuthoringDraftIntegrityError('CONTENT_HASH_MISMATCH');
  }
  if (bytes.byteLength !== expected.payloadBytes) {
    throw new AuthoringDraftIntegrityError('PAYLOAD_BYTES_MISMATCH');
  }

  const wire = typeof value === 'object' && value !== null
    ? value as Readonly<{ schemaVersion?: unknown; data?: unknown }>
    : undefined;
  const wireVersion = wire?.schemaVersion;
  const contentVersion = typeof wire?.data === 'object' && wire.data !== null && 'contentVersion' in wire.data
    ? wire.data.contentVersion
    : undefined;
  // The current envelope already validates the current data. Going through the
  // migration codec would parse the whole Draft again after that same schema.
  const decoded = wireVersion === AuthoringDraftSchemaVersion && contentVersion === CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION
    ? authoringDraftCodec.currentSchema.parse(value)
    : authoringDraftCodec.decode(value);
  // Decoding succeeded, so the wire version is one of the persisted versions.
  const persistedSchemaVersion = wireVersion === 4 ? 4 : wireVersion === 3 ? 3 : wireVersion === 2 ? 2 : 1;
  return Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    persistedSchemaVersion,
    envelope: decoded,
    data: decoded.data,
  });
}

export function parseAuthoringDraftForStorage(
  value: unknown,
): AuthoringDraftData {
  return authoringDraftDataSchema.parse(value);
}

export function encodeValidatedAuthoringDraftForStorage(
  data: AuthoringDraftData,
): EncodedAuthoringDraft {
  const envelope: ReturnType<typeof authoringDraftCodec.encode> = Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    data,
  });
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    envelope,
    canonicalJson,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    payloadBytes: bytes.byteLength,
  });
}

export function encodeAuthoringDraftForStorage(
  data: unknown,
): EncodedAuthoringDraft {
  return encodeValidatedAuthoringDraftForStorage(
    parseAuthoringDraftForStorage(data),
  );
}
