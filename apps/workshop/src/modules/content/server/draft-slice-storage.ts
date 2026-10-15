import 'server-only';

import { createHash } from 'node:crypto';

import {
  authoringDraftEnvelopeSchemaV1,
  applyAuthoringDraftSlices,
  authoringDraftSliceAddressSchemaV2,
  authoringDraftSliceCodec,
  parseAuthoringDraftSlice,
  type AuthoringDraftDataV2,
  type AuthoringDraftSliceAddressV2,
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
  kind: AuthoringDraftSliceAddressV2['kind'];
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
  baseData: AuthoringDraftDataV2;
}>;

export type EncodedAuthoringDraftSlice = Readonly<{
  envelope: ReturnType<typeof authoringDraftSliceCodec.encode>;
  contentHash: string;
  payloadBytes: number;
}>;

export type AuthoringDraftSliceWrite = Readonly<{
  address: AuthoringDraftSliceAddressV2;
  encoded: EncodedAuthoringDraftSlice;
}>;

export class AuthoringDraftSliceIntegrityError extends Error {
  constructor(readonly code:
  | 'SLICE_CONTENT_HASH_MISMATCH'
  | 'SLICE_PAYLOAD_BYTES_MISMATCH'
  | 'SLICE_REVISION_INVALID'
  | 'SLICE_ADDRESS_MISMATCH'
  | 'SLICE_VERSION_INVALID'
  | 'PROJECTION_ORDER_INVALID'
  | 'PROJECTION_ENTRY_TYPE_MISMATCH'
  | 'PROJECTION_ENTRY_IDENTITY_DUPLICATE'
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
  address: Pick<AuthoringDraftSliceAddressV2, 'kind' | 'itemKey'>,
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
  address: AuthoringDraftSliceAddressV2,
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
  const address = authoringDraftSliceAddressSchemaV2.parse(rawAddress);
  const canonicalJson = requireCanonicalJson(value);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  if (sha256(bytes) !== expected.contentHash) {
    throw new AuthoringDraftSliceIntegrityError('SLICE_CONTENT_HASH_MISMATCH');
  }
  if (bytes.byteLength !== expected.payloadBytes) {
    throw new AuthoringDraftSliceIntegrityError('SLICE_PAYLOAD_BYTES_MISMATCH');
  }
  const wire = authoringDraftSliceCodec.persistedSchema.parse(value);
  if (wire.schemaVersion === 1 && address.kind === 'opening_presets') {
    throw new AuthoringDraftSliceIntegrityError('SLICE_VERSION_INVALID');
  }
  // Both shipped slice versions have an identity migration. The owning value
  // schema below validates the body; parsing the same envelope again adds no gate.
  return parseAuthoringDraftSlice(address, wire.data);
}

export function materializeAuthoringDraftFromStorage(
  row: MaterializedAuthoringDraftStorage,
  slices: readonly PersistedAuthoringDraftSlice[],
): MaterializedAuthoringDraft {
  const base = decodeAuthoringDraftFromStorage(row.contentEnvelope, {
    contentHash: row.baseContentHash,
    payloadBytes: row.basePayloadBytes,
  });
  const decodedSlices: ParsedAuthoringDraftSliceV1[] = [];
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
    decodedSlices.push(decoded);
  }
  let data = applyAuthoringDraftSlices(base.data, decodedSlices);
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
    // Historical materialized hashes belong to V1 bytes, even though the
    // application receives normalized V2 data. Any V2 slice switches the
    // aggregate writer to V2; legacy reconstruction is then forbidden.
    let materializedIdentity = encoded;
    const legacySlices = slices.every((slice) => typeof slice.valueEnvelope === 'object' && slice.valueEnvelope !== null && 'schemaVersion' in slice.valueEnvelope && slice.valueEnvelope.schemaVersion === 1);
    if (base.persistedSchemaVersion === 1 && legacySlices) {
      const { openingPresets: ignoredPresets, ordering, ...legacyData } = data;
      const { openingPresetOrder: ignoredOrder, ...legacyOrdering } = ordering;
      void ignoredPresets;
      void ignoredOrder;
      const legacyEnvelope = authoringDraftEnvelopeSchemaV1.parse({ schemaVersion: 1, data: { ...legacyData, ordering: legacyOrdering } });
      const legacyBytes = Buffer.from(requireCanonicalJson(legacyEnvelope), 'utf8');
      materializedIdentity = { ...encoded, contentHash: sha256(legacyBytes), payloadBytes: legacyBytes.byteLength };
    }
    if (materializedIdentity.contentHash !== row.contentHash) {
      throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
    }
    if (materializedIdentity.payloadBytes !== row.payloadBytes) {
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
