import 'server-only';

import {
  AuthoringDraftSchemaVersion,
  authoringDraftDataSchema,
  authoringDraftEnvelopeSchemaV1,
  authoringDraftEnvelopeSchemaV2,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  applyAuthoringDraftSlices,
  authoringDraftSliceAddressSchemaV2,
  authoringDraftSliceCodec,
  authoringDraftSliceData,
  parseAuthoringDraftSlice,
  readAuthoringDraftSlice,
  type AuthoringDraftSliceAddressV2,
  type AuthoringDraftSliceDataV1,
  type AuthoringDraftSlicePersistedSchemaVersion,
  type ParsedAuthoringDraftSliceV1,
} from '@daoyuan/domain/mod-content/draft-slices';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  lowerWorkshopEntryOperations,
  lowerWorkshopEntryOrdering,
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { z } from 'zod';
import { canonicalJsonEquals, canonicalizeParsedJson } from '@daoyuan/schema/canonical-json';
import { canonicalJsonIdentity, canonicalJsonSha256, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';

import {
  decodeAuthoringDraftFromStorage,
  parseAuthoringDraftForStorage,
  type DecodedAuthoringDraft,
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

export type MaterializedAuthoringDraft = DecodedAuthoringDraft & Readonly<{ currentContentHash: string }>;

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
  return encodeSliceData(authoringDraftSliceData(slice));
}

/** A checked Draft and address already establish the slice's current schema. */
export function encodeSliceFromValidatedDraft(address: AuthoringDraftSliceAddressV2, draft: AuthoringDraftData) {
  return encodeSliceData(readAuthoringDraftSlice(draft, address));
}

function encodeSliceData(data: AuthoringDraftSliceDataV1): EncodedAuthoringDraftSlice {
  const envelope = authoringDraftSliceCodec.encode(data);
  const { sha256, payloadBytes } = canonicalJsonIdentity(envelope);
  return Object.freeze({
    envelope,
    contentHash: sha256,
    payloadBytes,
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
  const identity = canonicalJsonIdentity(value);
  if (identity.sha256 !== expected.contentHash) {
    throw new AuthoringDraftSliceIntegrityError('SLICE_CONTENT_HASH_MISMATCH');
  }
  if (identity.payloadBytes !== expected.payloadBytes) {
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

function matchesAggregate(row: MaterializedAuthoringDraftStorage, hash: string, payloadBytes: number): boolean {
  if (hash !== row.contentHash) return false;
  if (payloadBytes !== row.payloadBytes) {
    throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_PAYLOAD_BYTES_MISMATCH');
  }
  return true;
}

/**
 * Drafts written before entry-content tags used a fixed set of ordering fields
 * and entries without operations. A Draft holding a replacement cannot be one.
 */
function legacyMaterializedEnvelope(
  data: AuthoringDraftData,
  schemaVersion: 1 | 2,
): unknown {
  const { contentVersion: ignoredContentVersion, openingPresets, ordering, entries: currentEntries, ...rest } = data;
  const entries = lowerWorkshopEntryOperations(currentEntries, 1);
  if (entries === null) return null;
  const v1Data = { ...rest, entries };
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

function matchesHistoricalAggregate(
  row: MaterializedAuthoringDraftStorage,
  data: AuthoringDraftData,
  schemaVersion: AuthoringDraftSlicePersistedSchemaVersion,
  minimumContentVersion: WorkshopEntryContentVersion,
): boolean {
  if (schemaVersion === 1 || schemaVersion === 2) {
    const legacy = legacyMaterializedEnvelope(data, schemaVersion);
    if (legacy === null) return false;
    const identity = canonicalJsonIdentity(legacy);
    return matchesAggregate(row, identity.sha256, identity.payloadBytes);
  }
  // An untagged edit (e.g. README) can advance the writer's content version
  // without changing the tags on the base or entries. The stored hash
  // identifies its bytes. A version without operations held its entries
  // without them, as additions, the way its ordering lacked later keys.
  return WORKSHOP_ENTRY_CONTENT_VERSIONS.some(contentVersion => {
    if (contentVersion < minimumContentVersion
      || (schemaVersion === AuthoringDraftSchemaVersion && contentVersion === data.contentVersion)) {
      return false;
    }
    const ordering = lowerWorkshopEntryOrdering(data.ordering, contentVersion);
    const entries = lowerWorkshopEntryOperations(data.entries, contentVersion);
    if (!ordering || !entries) return false;
    const identity = canonicalJsonIdentity({ schemaVersion, data: { ...data, contentVersion, ordering, entries } });
    return matchesAggregate(row, identity.sha256, identity.payloadBytes);
  });
}

// Storage has validated every entry body and address. Keep the owning Draft
// refinements for ordering, unique local IDs and asset references after overlay.
const verifiedEntryOverlaySchema = authoringDraftDataSchema.safeExtend({
  entries: z.custom<AuthoringDraftData['entries']>(),
});

export function materializeAuthoringDraftFromStorage(
  row: MaterializedAuthoringDraftStorage,
  slices: readonly PersistedAuthoringDraftSlice[],
): MaterializedAuthoringDraft {
  const base = decodeAuthoringDraftFromStorage(row.contentEnvelope, {
    contentHash: row.baseContentHash,
    payloadBytes: row.basePayloadBytes,
  });
  if (slices.length === 0 && matchesAggregate(row, row.baseContentHash, row.basePayloadBytes)) {
    // A same-version read can upgrade the entry-content tag or strip extra
    // members. Only a lossless current base has the recorded current hash.
    if (base.persistedSchemaVersion === AuthoringDraftSchemaVersion
      && base.persistedContentVersion === CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION
      && canonicalJsonEquals(base.envelope, row.contentEnvelope)) {
      return Object.freeze({ ...base, currentContentHash: row.baseContentHash });
    }
    return Object.freeze({ ...base, get currentContentHash() { return canonicalJsonSha256(base.envelope); } });
  }
  const decodedSlices: ParsedAuthoringDraftSliceV1[] = [];
  let schemaVersion = base.persistedSchemaVersion;
  let currentEntryBodies = true;
  let minimumContentVersion = base.persistedContentVersion;
  const seen = new Set<string>();
  for (const slice of slices) {
    if (
      !Number.isSafeInteger(slice.draftRevision)
      || slice.draftRevision <= 0
      || slice.draftRevision > row.revision
    ) {
      throw new AuthoringDraftSliceIntegrityError('SLICE_REVISION_INVALID');
    }
    const { schemaVersion: sliceVersion, slice: decoded } = decodeVersionedSlice(
      authoringDraftSliceAddressSchemaV2.parse({ kind: slice.kind, itemKey: slice.itemKey }),
      slice.valueEnvelope,
      { contentHash: slice.valueHash, payloadBytes: slice.valueBytes },
    );
    if (decoded.kind === 'entry' && decoded.present && decoded.contentVersion !== CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION) {
      currentEntryBodies = false;
    }
    if (sliceVersion > schemaVersion) schemaVersion = sliceVersion;
    if ('contentVersion' in decoded && decoded.contentVersion > minimumContentVersion) {
      minimumContentVersion = decoded.contentVersion;
    }
    const identity = addressIdentity(decoded);
    if (seen.has(identity)) {
      throw new AuthoringDraftSliceIntegrityError('DUPLICATE_SLICE');
    }
    seen.add(identity);
    decodedSlices.push(decoded);
  }
  const overlay = applyAuthoringDraftSlices(base.data, decodedSlices);
  const data = currentEntryBodies ? verifiedEntryOverlaySchema.parse(overlay) : parseAuthoringDraftForStorage(overlay);
  // Base and slice identities admitted strict JSON. Their decoded, detached
  // values and the checked overlay need only canonical ordering for the final hash.
  const envelope = Object.freeze({ schemaVersion: AuthoringDraftSchemaVersion, data });
  const canonical = canonicalizeParsedJson(envelope);
  const currentHash = sha256Utf8(canonical);
  if (!matchesAggregate(row, currentHash, Buffer.byteLength(canonical, 'utf8'))
    && (slices.length === 0 || !matchesHistoricalAggregate(row, data, schemaVersion, minimumContentVersion))) {
    throw new AuthoringDraftSliceIntegrityError('MATERIALIZED_CONTENT_HASH_MISMATCH');
  }
  return Object.freeze({
    ...base,
    data,
    envelope,
    currentContentHash: currentHash,
  });
}
