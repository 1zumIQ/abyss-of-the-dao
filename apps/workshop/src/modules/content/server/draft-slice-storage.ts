import 'server-only';

import { createHash } from 'node:crypto';

import {
  applyAuthoringDraftSlice,
  authoringDraftDataSchemaV1,
  authoringDraftSliceAddressSchemaV1,
  authoringDraftSliceAddresses,
  authoringDraftSliceCodec,
  parseAuthoringDraftSliceValue,
  readAuthoringDraftSlice,
  type AuthoringDraftDataV1,
  type AuthoringDraftSliceAddressV1,
  type AuthoringDraftSliceDataV1,
} from '@/modules/content/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  decodeAuthoringDraftFromStorage,
  encodeAuthoringDraftForStorage,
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

function addressIdentity(address: AuthoringDraftSliceAddressV1): string {
  return `${address.kind}\0${address.itemKey}`;
}

export function encodeAuthoringDraftSliceForStorage(
  address: AuthoringDraftSliceAddressV1,
  rawData: AuthoringDraftSliceDataV1,
): EncodedAuthoringDraftSlice {
  const data = parseAuthoringDraftSliceValue(address, rawData);
  const envelope = authoringDraftSliceCodec.encode(data);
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
): Readonly<{
  address: AuthoringDraftSliceAddressV1;
  data: AuthoringDraftSliceDataV1;
}> {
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
  return Object.freeze({
    address,
    data: parseAuthoringDraftSliceValue(address, decoded.data),
  });
}

export function materializeAuthoringDraftFromStorage(
  row: MaterializedAuthoringDraftStorage,
  slices: readonly PersistedAuthoringDraftSlice[],
): MaterializedAuthoringDraft {
  const base = decodeAuthoringDraftFromStorage(row.contentEnvelope, {
    contentHash: row.baseContentHash,
    payloadBytes: row.basePayloadBytes,
  });
  let data = structuredClone(base.data);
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
    const identity = addressIdentity(decoded.address);
    if (seen.has(identity)) {
      throw new AuthoringDraftSliceIntegrityError('DUPLICATE_SLICE');
    }
    seen.add(identity);
    data = applyAuthoringDraftSlice(data, decoded.address, decoded.data);
  }
  data = authoringDraftDataSchemaV1.parse(data);
  let envelope = base.envelope;

  if (slices.length === 0) {
    if (row.contentHash !== row.baseContentHash) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
    }
    if (row.payloadBytes !== row.basePayloadBytes) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_PAYLOAD_BYTES_MISMATCH');
    }
  } else {
    const encoded = encodeAuthoringDraftForStorage(data);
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

function sliceDataEqual(
  left: AuthoringDraftSliceDataV1,
  right: AuthoringDraftSliceDataV1,
): boolean {
  return requireCanonicalJson(authoringDraftSliceCodec.encode(left))
    === requireCanonicalJson(authoringDraftSliceCodec.encode(right));
}

export function planAuthoringDraftSliceWrites(
  base: AuthoringDraftDataV1,
  current: AuthoringDraftDataV1,
  proposed: AuthoringDraftDataV1,
): readonly AuthoringDraftSliceWrite[] {
  const writes: AuthoringDraftSliceWrite[] = [];
  for (const address of authoringDraftSliceAddresses(base, current, proposed)) {
    const currentData = readAuthoringDraftSlice(current, address);
    const proposedData = readAuthoringDraftSlice(proposed, address);
    if (sliceDataEqual(currentData, proposedData)) continue;
    writes.push(Object.freeze({
      address,
      encoded: encodeAuthoringDraftSliceForStorage(address, proposedData),
    }));
  }
  return Object.freeze(writes);
}
