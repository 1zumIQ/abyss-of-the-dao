import 'server-only';

import { createHash } from 'node:crypto';

import {
  applyAuthoringDraftSlice,
  authoringDraftSliceAddressSchemaV1,
  authoringDraftSliceCodec,
  parseAuthoringDraftSlice,
  type AuthoringDraftDataV1,
  type AuthoringDraftSliceAddressV1,
  type AuthoringDraftSliceDataV1,
  type ParsedAuthoringDraftSliceV1,
} from '@/modules/content/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  decodeAuthoringDraftFromStorage,
  encodeValidatedAuthoringDraftForStorage,
  parseAuthoringDraftForStorage,
  type DecodedAuthoringDraft,
} from './draft-storage';

export type PersistedAuthoringDraftSlice = Readonly<{
  draftRevision: number;
  kind: AuthoringDraftSliceAddressV1['kind'];
  itemKey: string;
  valueEnvelope: unknown;
  valueHash: string;
  valueBytes: number;
}>;

export type MaterializedAuthoringDraftStorage = Readonly<{
  draftId: string;
  revision: number;
  contentEnvelope: unknown;
  contentHash: string;
  payloadBytes: number;
  baseContentHash: string;
  basePayloadBytes: number;
}>;

export type MaterializedAuthoringDraft = DecodedAuthoringDraft & Readonly<{
  baseData: AuthoringDraftDataV1;
}>;

export type EncodedAuthoringDraftSlice = Readonly<{
  envelope: ReturnType<typeof authoringDraftSliceCodec.encode>;
  contentHash: string;
  payloadBytes: number;
}>;

export type AuthoringDraftSliceWrite = Readonly<{
  address: AuthoringDraftSliceAddressV1;
  encoded: EncodedAuthoringDraftSlice;
}>;

export class AuthoringDraftSliceIntegrityError extends Error {
  constructor(readonly code:
  | 'SLICE_CONTENT_HASH_MISMATCH'
  | 'SLICE_PAYLOAD_BYTES_MISMATCH'
  | 'SLICE_REVISION_INVALID'
  | 'DUPLICATE_SLICE'
  | 'MATERIALIZED_CONTENT_HASH_MISMATCH'
  | 'MATERIALIZED_PAYLOAD_BYTES_MISMATCH') {
    super(`Workshop Authoring Draft slice integrity failed: ${code}`);
    this.name = 'AuthoringDraftSliceIntegrityError';
  }
}

function sha256(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function addressIdentity(
  address: Pick<AuthoringDraftSliceAddressV1, 'kind' | 'itemKey'>,
): string {
  return `${address.kind}\0${address.itemKey}`;
}

function parsedSliceData(
  slice: ParsedAuthoringDraftSliceV1,
): AuthoringDraftSliceDataV1 {
  return slice.present
    ? Object.freeze({ present: true, value: slice.value })
    : Object.freeze({ present: false });
}

export function encodeAuthoringDraftSliceForStorage(
  address: AuthoringDraftSliceAddressV1,
  rawData: AuthoringDraftSliceDataV1,
): EncodedAuthoringDraftSlice {
  const slice = parseAuthoringDraftSlice(address, rawData);
  const envelope = authoringDraftSliceCodec.encode(parsedSliceData(slice));
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    envelope,
    contentHash: sha256(bytes),
    payloadBytes: bytes.byteLength,
  });
}

export function decodeAuthoringDraftSliceFromStorage(
  rawAddress: Readonly<{ kind: string; itemKey: string }>,
  value: unknown,
  expected: Readonly<{ contentHash: string; payloadBytes: number }>,
): ParsedAuthoringDraftSliceV1 {
  const address = authoringDraftSliceAddressSchemaV1.parse(rawAddress);
  const canonicalJson = requireCanonicalJson(value);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  if (sha256(bytes) !== expected.contentHash) {
    throw new AuthoringDraftSliceIntegrityError('SLICE_CONTENT_HASH_MISMATCH');
  }
  if (bytes.byteLength !== expected.payloadBytes) {
    throw new AuthoringDraftSliceIntegrityError('SLICE_PAYLOAD_BYTES_MISMATCH');
  }
  const decoded = authoringDraftSliceCodec.decode(value);
  return parseAuthoringDraftSlice(address, decoded.data);
}

export function materializeAuthoringDraftFromStorage(
  row: MaterializedAuthoringDraftStorage,
  slices: readonly PersistedAuthoringDraftSlice[],
): MaterializedAuthoringDraft {
  const base = decodeAuthoringDraftFromStorage(row.contentEnvelope, {
    contentHash: row.baseContentHash,
    payloadBytes: row.basePayloadBytes,
  });
  let data = base.data;
  const seen = new Set<string>();
  for (const slice of slices) {
    if (
      !Number.isSafeInteger(slice.draftRevision)
      || slice.draftRevision <= 0
      || slice.draftRevision > row.revision
    ) {
      throw new AuthoringDraftSliceIntegrityError('SLICE_REVISION_INVALID');
    }
    const decoded = decodeAuthoringDraftSliceFromStorage(
      { kind: slice.kind, itemKey: slice.itemKey },
      slice.valueEnvelope,
      { contentHash: slice.valueHash, payloadBytes: slice.valueBytes },
    );
    const identity = addressIdentity(decoded);
    if (seen.has(identity)) {
      throw new AuthoringDraftSliceIntegrityError('DUPLICATE_SLICE');
    }
    seen.add(identity);
    data = applyAuthoringDraftSlice(data, decoded);
  }
  let envelope = base.envelope;

  if (slices.length === 0) {
    if (row.contentHash !== row.baseContentHash) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
    }
    if (row.payloadBytes !== row.basePayloadBytes) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_PAYLOAD_BYTES_MISMATCH');
    }
  } else {
    data = parseAuthoringDraftForStorage(data);
    const encoded = encodeValidatedAuthoringDraftForStorage(data);
    envelope = encoded.envelope;
    if (encoded.contentHash !== row.contentHash) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
    }
    if (encoded.payloadBytes !== row.payloadBytes) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_PAYLOAD_BYTES_MISMATCH');
    }
  }

  return Object.freeze({
    ...base,
    data,
    baseData: base.data,
    envelope,
  });
}
