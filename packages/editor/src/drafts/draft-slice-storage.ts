import 'server-only';

import { createHash } from 'node:crypto';

import {
  authoringDraftEnvelopeSchemaV1,
  authoringDraftEnvelopeSchemaV2,
  authoringDraftEnvelopeSchemaV3,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  applyAuthoringDraftSlices,
  authoringDraftSliceAddressSchemaV2,
  authoringDraftSliceCodec,
  authoringDraftSliceData,
  parseAuthoringDraftSlice,
  type AuthoringDraftSliceAddressV2,
  type AuthoringDraftSliceDataV1,
  type AuthoringDraftSlicePersistedSchemaVersion,
  type ParsedAuthoringDraftSliceV1,
} from '@daoyuan/domain/mod-content/draft-slices';
import { lowerWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  decodeAuthoringDraftFromStorage,
  encodeValidatedAuthoringDraftForStorage,
  parseAuthoringDraftForStorage,
  type DecodedAuthoringDraft,
  type EncodedAuthoringDraft,
} from './draft-storage';

type PersistedAuthoringDraftSlice = Readonly<{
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

export type MaterializedAuthoringDraft = DecodedAuthoringDraft;

type EncodedAuthoringDraftSlice = Readonly<{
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
  | 'MATERIALIZED_PAYLOAD_BYTES_MISMATCH', options?: ErrorOptions) {
    super(`Workshop Authoring Draft slice integrity failed: ${code}`, options);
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

export function encodeAuthoringDraftSliceForStorage(
  address: AuthoringDraftSliceAddressV2,
  rawData: AuthoringDraftSliceDataV1,
): EncodedAuthoringDraftSlice {
  const slice = parseAuthoringDraftSlice(address, rawData);
  const envelope = authoringDraftSliceCodec.encode(authoringDraftSliceData(slice));
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    envelope,
    contentHash: sha256(bytes),
    payloadBytes: bytes.byteLength,
  });
}

/** Verifies one slice's stored bytes once, then parses its value once. */
export function decodeAuthoringDraftSliceFromStorage(
  address: AuthoringDraftSliceAddressV2,
  value: unknown,
  expected: Readonly<{ contentHash: string; payloadBytes: number }>,
): ParsedAuthoringDraftSliceV1 {
  return decodeVersionedSlice(address, value, expected).slice;
}

function decodeVersionedSlice(
  address: AuthoringDraftSliceAddressV2,
  value: unknown,
  expected: Readonly<{ contentHash: string; payloadBytes: number }>,
): Readonly<{
  schemaVersion: AuthoringDraftSlicePersistedSchemaVersion;
  slice: ParsedAuthoringDraftSliceV1;
}> {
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
  // Slice envelopes have an identity data migration. The value schema of the
  // stored envelope version validates the body, so v1/v2 never admit scripts.
  return Object.freeze({
    schemaVersion: wire.schemaVersion,
    slice: parseAuthoringDraftSlice(address, wire.data, wire.schemaVersion),
  });
}

type MaterializedIdentity = Readonly<{ contentHash: string; payloadBytes: number }>;

function canonicalIdentity(value: unknown): MaterializedIdentity {
  const bytes = Buffer.from(requireCanonicalJson(value), 'utf8');
  return { contentHash: sha256(bytes), payloadBytes: bytes.byteLength };
}

function matchesRow(identity: MaterializedIdentity, row: MaterializedAuthoringDraftStorage): boolean {
  return identity.contentHash === row.contentHash && identity.payloadBytes === row.payloadBytes;
}

/** Re-encodes current data as the shipped Draft version that wrote its materialized hash. */
function legacyMaterializedEnvelope(
  data: AuthoringDraftData,
  schemaVersion: 1 | 2 | 3,
): unknown {
  // Shipped readers admit only Drafts without Regex/script references, whose
  // remaining fields have the v3 meaning.
  if (schemaVersion === 3) return authoringDraftEnvelopeSchemaV3.parse({ schemaVersion: 3, data });
  const { contentVersion: ignoredContentVersion, openingPresets, ordering, ...v1Data } = data;
  void ignoredContentVersion;
  // Shipped Drafts are entry-content 1; a later ordering that is not empty
  // fails their strict ordering below.
  const { openingPresetOrder, ...v1Ordering } = lowerWorkshopEntryOrdering(ordering, 1) ?? ordering;
  if (schemaVersion === 2) {
    return authoringDraftEnvelopeSchemaV2.parse({
      schemaVersion: 2,
      data: { ...v1Data, openingPresets, ordering: { ...v1Ordering, openingPresetOrder } },
    });
  }
  return authoringDraftEnvelopeSchemaV1.parse({
    schemaVersion: 1,
    data: { ...v1Data, ordering: v1Ordering },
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
  const decodedSlices: ParsedAuthoringDraftSliceV1[] = [];
  let identityVersion: AuthoringDraftSlicePersistedSchemaVersion = base.persistedSchemaVersion;
  const seen = new Set<string>();
  for (const slice of slices) {
    if (
      !Number.isSafeInteger(slice.draftRevision)
      || slice.draftRevision <= 0
      || slice.draftRevision > row.revision
    ) {
      throw new AuthoringDraftSliceIntegrityError('SLICE_REVISION_INVALID');
    }
    const { schemaVersion, slice: decoded } = decodeVersionedSlice(
      authoringDraftSliceAddressSchemaV2.parse({ kind: slice.kind, itemKey: slice.itemKey }),
      slice.valueEnvelope,
      { contentHash: slice.valueHash, payloadBytes: slice.valueBytes },
    );
    if (schemaVersion > identityVersion) identityVersion = schemaVersion;
    const identity = addressIdentity(decoded);
    if (seen.has(identity)) {
      throw new AuthoringDraftSliceIntegrityError('DUPLICATE_SLICE');
    }
    seen.add(identity);
    decodedSlices.push(decoded);
  }
  let data = applyAuthoringDraftSlices(base.data, decodedSlices);
  let envelope = base.envelope;
  let current: EncodedAuthoringDraft | null = null;
  let materializedIdentity: MaterializedIdentity;

  if (slices.length === 0) {
    materializedIdentity = { contentHash: row.baseContentHash, payloadBytes: row.basePayloadBytes };
  } else {
    data = parseAuthoringDraftForStorage(data);
    current = encodeValidatedAuthoringDraftForStorage(data);
    envelope = current.envelope;
    // Historical materialized hashes belong to the bytes their writer emitted,
    // even though the application receives normalized current data. The newest
    // persisted version among the base and its slices identifies that writer.
    materializedIdentity = identityVersion === 4
      ? current
      : canonicalIdentity(legacyMaterializedEnvelope(data, identityVersion));
  }
  if (identityVersion !== 4 && !matchesRow(materializedIdentity, row)) {
    // A current writer whose mutation changed no slice records current bytes
    // over an older base and older slices.
    current ??= encodeValidatedAuthoringDraftForStorage(data);
    if (matchesRow(current, row)) materializedIdentity = current;
  }
  if (materializedIdentity.contentHash !== row.contentHash) {
    throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
  }
  if (materializedIdentity.payloadBytes !== row.payloadBytes) {
    throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_PAYLOAD_BYTES_MISMATCH');
  }

  return Object.freeze({
    ...base,
    data,
    envelope,
  });
}
