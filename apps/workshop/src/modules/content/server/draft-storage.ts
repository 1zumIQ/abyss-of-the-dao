import 'server-only';

import { createHash } from 'node:crypto';

import {
  AuthoringDraftSchemaVersion,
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
  persistedSchemaVersion: number;
  migrated: boolean;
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

function readPersistedSchemaVersion(value: unknown): number {
  if (
    typeof value === 'object'
    && value !== null
    && 'schemaVersion' in value
    && typeof value.schemaVersion === 'number'
    && Number.isSafeInteger(value.schemaVersion)
  ) {
    return value.schemaVersion;
  }
  return AuthoringDraftSchemaVersion;
}

export function decodeAuthoringDraftFromStorage(
  value: unknown,
  expected: PersistedAuthoringDraftIntegrity,
): DecodedAuthoringDraft {
  // Persistence identity belongs to the historical wire value. Verify it before
  // Zod strips same-version additions or the codec migrates an older envelope.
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
  const persistedSchemaVersion = readPersistedSchemaVersion(value);
  return Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    persistedSchemaVersion,
    migrated: persistedSchemaVersion !== AuthoringDraftSchemaVersion,
    envelope: decoded,
    data: decoded.data,
  });
}

export function encodeAuthoringDraftForStorage(
  data: AuthoringDraftDataV1,
): EncodedAuthoringDraft {
  const envelope = authoringDraftCodec.encode(data);
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    envelope,
    canonicalJson,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    payloadBytes: bytes.byteLength,
  });
}
