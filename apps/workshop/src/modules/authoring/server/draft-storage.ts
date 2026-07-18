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
  data: AuthoringDraftDataV1;
}>;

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

export function decodeAuthoringDraftFromStorage(value: unknown): DecodedAuthoringDraft {
  const decoded = authoringDraftCodec.decode(value);
  const persistedSchemaVersion = readPersistedSchemaVersion(value);
  return Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    persistedSchemaVersion,
    migrated: persistedSchemaVersion !== AuthoringDraftSchemaVersion,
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
