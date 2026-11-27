import 'server-only';

import type { WorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import {
  AuthoringDraftSchemaVersion,
  authoringDraftDataSchema,
  authoringDraftCodec,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

export type EncodedAuthoringDraft = Readonly<{
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  canonicalJson: string;
  contentHash: string;
  payloadBytes: number;
}>;

export type DecodedAuthoringDraft = Readonly<{
  schemaVersion: typeof AuthoringDraftSchemaVersion;
  persistedSchemaVersion: 1 | 2 | 3 | 4;
  persistedContentVersion: WorkshopEntryContentVersion;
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
  const identity = canonicalJsonIdentity(value);
  if (identity.sha256 !== expected.contentHash) {
    throw new AuthoringDraftIntegrityError('CONTENT_HASH_MISMATCH');
  }
  if (identity.payloadBytes !== expected.payloadBytes) {
    throw new AuthoringDraftIntegrityError('PAYLOAD_BYTES_MISMATCH');
  }

  const decoded = authoringDraftCodec.decode(value);
  // The codec verified both wire tags before upgrading them. Draft v1/v2 predate the content tag.
  const wire = value as { schemaVersion: 1 | 2 } | {
    schemaVersion: 3 | 4; data: { contentVersion: WorkshopEntryContentVersion };
  };
  return Object.freeze({
    schemaVersion: AuthoringDraftSchemaVersion,
    persistedSchemaVersion: wire.schemaVersion,
    persistedContentVersion: wire.schemaVersion === 3 || wire.schemaVersion === 4 ? wire.data.contentVersion : 1,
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
  const { canonicalJson, sha256, payloadBytes } = canonicalJsonIdentity(envelope);
  return Object.freeze({
    envelope,
    canonicalJson,
    contentHash: sha256,
    payloadBytes,
  });
}

export function encodeAuthoringDraftForStorage(
  data: unknown,
): EncodedAuthoringDraft {
  return encodeValidatedAuthoringDraftForStorage(
    parseAuthoringDraftForStorage(data),
  );
}
