import 'server-only';

import { createHash } from 'node:crypto';

import {
  AuthoringDraftSchemaVersion,
  authoringDraftDataSchemaV1,
  authoringDraftCodec,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

export type EncodedAuthoringDraft = Readonly<{
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  canonicalJson: string;
  contentHash: string;
  payloadBytes: number;
}>;

export type DecodedAuthoringDraft = Readonly<{
  schemaVersion: typeof AuthoringDraftSchemaVersion;
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  data: AuthoringDraftDataV1;
}>;

export type PersistedAuthoringDraftIntegrity = Readonly<{
  contentHash: string;
  payloadBytes: number;
}>;

export class AuthoringDraftIntegrityError extends Error {
  constructor(readonly code: 'CONTENT_HASH_MISMATCH' | 'PAYLOAD_BYTES_MISMATCH') {
    super(code === 'CONTENT_HASH_MISMATCH'
      ? 'Authoring Draft hash does not match its persisted envelope'
      : 'Authoring Draft byte length does not match its persisted envelope');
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

  const decoded = authoringDraftCodec.decode(value);
  return Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    envelope: decoded,
    data: decoded.data,
  });
}

export function parseAuthoringDraftForStorage(
  value: unknown,
): AuthoringDraftDataV1 {
  return authoringDraftDataSchemaV1.parse(value);
}

export function encodeValidatedAuthoringDraftForStorage(
  data: AuthoringDraftDataV1,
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
