import {
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  cardManifestCodec,
  canonicalizeJson,
  computeCardManifestHash,
  createCardManifestExactNameIndex,
  sourceContentHashSchema,
  type BuiltinEntryId,
  type CardCoreVersion,
  type CardManifestDataV2,
  type ManagedEntryDefinitionV1,
  type SourceContentHash,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  localRegexSourceLocatorSchema,
  localWorldbookSourceLocatorSchema,
  type LocalEntryContentIdentityV1,
  type LocalRegexProjectionV1,
  type LocalSnapshotV1,
  type LocalWorldbookProjectionV1,
} from './local-snapshot';
import {
  requireVerifiedPinnedRegistryIndexV1,
  type VerifiedPinnedRegistryIndexV1,
} from './pinned-registry';

export const localManagedEntryBindingStatuses = [
  'exact',
  'modified',
  'unverified',
  'ambiguous',
  'unmatched',
] as const;

export type LocalManagedEntryBindingStatus =
  typeof localManagedEntryBindingStatuses[number];

export const localCardManifestBindingDiagnosticCodes = [
  'CARD_MANIFEST_NAME_MISMATCH',
  'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
  'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
  'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
  'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
  'CARD_MANIFEST_ENTRY_ENABLED_INVALID',
] as const;

export type LocalCardManifestBindingDiagnosticCode =
  typeof localCardManifestBindingDiagnosticCodes[number];

export type LocalCardManifestBindingDiagnostic = Readonly<{
  code: LocalCardManifestBindingDiagnosticCode;
}>;

type LocalManagedEntryBindingBaseV1 = Readonly<{
  entryId: BuiltinEntryId;
  kind: ManagedEntryDefinitionV1['kind'];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

export type LocalManagedEntryLocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'exact' | 'modified' | 'unverified';
  sourceIndex: number;
  enabled: boolean | null;
}>;

export type LocalManagedEntryUnlocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'ambiguous' | 'unmatched';
  sourceIndex: null;
  enabled: null;
}>;

export type LocalManagedEntryBindingV1 =
  | LocalManagedEntryLocatedBindingV1
  | LocalManagedEntryUnlocatedBindingV1;

export type ExactLocalCardManifestBindingV1 = Readonly<{
  status: 'exact';
  coverage: WorkshopTavernSnapshotCoverageV1;
  coreVersion: CardCoreVersion;
  cardManifestHash: SourceContentHash;
  matchedNameKind: 'formal' | 'alias';
  manifest: CardManifestDataV2;
  entries: readonly LocalManagedEntryBindingV1[];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

export type UnsupportedLocalCardManifestBindingV1 = Readonly<{
  status: 'unsupported-card';
  coverage: WorkshopTavernSnapshotCoverageV1;
  coreVersion: null;
  cardManifestHash: null;
  matchedNameKind: null;
  manifest: null;
  entries: readonly LocalManagedEntryBindingV1[];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

export type LocalCardManifestBindingV1 =
  | ExactLocalCardManifestBindingV1
  | UnsupportedLocalCardManifestBindingV1;

type LocalSourceCandidate = Readonly<{
  sourceIndex: number;
  sourceId: number | string | null;
  sourceName: string | null;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1;
}>;

type LocalSourceCandidateIndex = Readonly<{
  byId: ReadonlyMap<number | string, readonly LocalSourceCandidate[]>;
  byName: ReadonlyMap<string, readonly LocalSourceCandidate[]>;
}>;

const diagnostic = (
  code: LocalCardManifestBindingDiagnosticCode,
): LocalCardManifestBindingDiagnostic => Object.freeze({ code });

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseField<Output>(
  schema: Readonly<{ safeParse(value: unknown):
    | Readonly<{ success: true; data: Output }>
    | Readonly<{ success: false }> }>,
  value: unknown,
): Output | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

function createWorldbookCandidates(
  projections: readonly LocalWorldbookProjectionV1[],
): readonly LocalSourceCandidate[] {
  return projections.map((projection) => {
    const sourceRecord = projection.contentIdentity.kind === 'source-record'
      && isRecord(projection.contentIdentity.value)
      ? projection.contentIdentity.value
      : null;
    return Object.freeze({
      sourceIndex: projection.sourceIndex,
      sourceId: sourceRecord === null
        ? projection.locator?.sourceId ?? null
        : parseField(localWorldbookSourceLocatorSchema.shape.id, sourceRecord.id),
      sourceName: sourceRecord === null
        ? projection.locator?.sourceName ?? null
        : parseField(
          localWorldbookSourceLocatorSchema.shape.comment,
          sourceRecord.comment,
        ),
      enabled: projection.enabled,
      contentIdentity: projection.contentIdentity,
    });
  });
}

function createRegexCandidates(
  projections: readonly LocalRegexProjectionV1[],
): readonly LocalSourceCandidate[] {
  return projections.map((projection) => {
    const sourceRecord = projection.contentIdentity.kind === 'source-record'
      && isRecord(projection.contentIdentity.value)
      ? projection.contentIdentity.value
      : null;
    return Object.freeze({
      sourceIndex: projection.sourceIndex,
      sourceId: sourceRecord === null
        ? projection.locator?.sourceId ?? null
        : parseField(localRegexSourceLocatorSchema.shape.id, sourceRecord.id),
      sourceName: sourceRecord === null
        ? projection.locator?.sourceName ?? null
        : parseField(
          localRegexSourceLocatorSchema.shape.scriptName,
          sourceRecord.scriptName,
        ),
      enabled: projection.enabled,
      contentIdentity: projection.contentIdentity,
    });
  });
}

function appendCandidate<Key extends number | string>(
  index: Map<Key, LocalSourceCandidate[]>,
  key: Key | null,
  candidate: LocalSourceCandidate,
): void {
  if (key === null) return;
  const existing = index.get(key);
  if (existing) {
    existing.push(candidate);
  } else {
    index.set(key, [candidate]);
  }
}

function indexCandidates(
  candidates: readonly LocalSourceCandidate[],
): LocalSourceCandidateIndex {
  const byId = new Map<number | string, LocalSourceCandidate[]>();
  const byName = new Map<string, LocalSourceCandidate[]>();
  for (const candidate of candidates) {
    appendCandidate(byId, candidate.sourceId, candidate);
    appendCandidate(byName, candidate.sourceName, candidate);
  }
  for (const values of byId.values()) Object.freeze(values);
  for (const values of byName.values()) Object.freeze(values);
  return Object.freeze({ byId, byName });
}

async function computeLocalIdentityHash(
  identity: LocalEntryContentIdentityV1,
): Promise<SourceContentHash> {
  if (identity.kind === 'source-record' && !isRecord(identity.value)) {
    throw new TypeError('Located LocalSnapshot source entry must be a JSON object');
  }
  const canonical = canonicalizeJson(
    identity.kind === 'source-record'
      ? identity.value
      : workshopTavernObservableHashPayloadV1(identity.value),
  );
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
  return sourceContentHashSchema.parse(`sha256:${hex}`);
}

function locateCandidate(
  definition: ManagedEntryDefinitionV1,
  candidates: LocalSourceCandidateIndex,
): Readonly<{
  status: 'located';
  candidate: LocalSourceCandidate;
}> | Readonly<{
  status: 'ambiguous' | 'unmatched';
}> {
  const binding = definition.sourceBinding;
  const evidenceBySourceIndex = new Map<number, LocalSourceCandidate>();
  for (const candidate of candidates.byId.get(binding.sourceId) ?? []) {
    evidenceBySourceIndex.set(candidate.sourceIndex, candidate);
  }
  for (const candidate of candidates.byName.get(binding.sourceName) ?? []) {
    evidenceBySourceIndex.set(candidate.sourceIndex, candidate);
  }
  const evidenceCandidates = [...evidenceBySourceIndex.values()];
  const exactCandidates = evidenceCandidates.filter((candidate) => (
    candidate.sourceId === binding.sourceId
    && candidate.sourceName === binding.sourceName
  ));

  if (exactCandidates.length === 1 && evidenceCandidates.length === 1) {
    return { status: 'located', candidate: exactCandidates[0]! };
  }
  if (evidenceCandidates.length > 0) return { status: 'ambiguous' };
  return { status: 'unmatched' };
}

async function bindManagedEntry(
  definition: ManagedEntryDefinitionV1,
  candidates: LocalSourceCandidateIndex,
): Promise<LocalManagedEntryBindingV1> {
  const located = locateCandidate(definition, candidates);
  if (located.status !== 'located') {
    return Object.freeze({
      entryId: definition.entryId,
      kind: definition.kind,
      status: located.status,
      sourceIndex: null,
      enabled: null,
      diagnostics: Object.freeze([diagnostic(
        located.status === 'ambiguous'
          ? 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'
          : 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
      )]),
    });
  }

  if (
    located.candidate.contentIdentity.kind === 'tavern-observable'
    && definition.sourceBinding.tavernObservableHash === undefined
  ) {
    const diagnostics: LocalCardManifestBindingDiagnostic[] = [
      diagnostic('CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING'),
    ];
    if (located.candidate.enabled === null) {
      diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID'));
    }
    return Object.freeze({
      entryId: definition.entryId,
      kind: definition.kind,
      status: 'unverified',
      sourceIndex: located.candidate.sourceIndex,
      enabled: located.candidate.enabled,
      diagnostics: Object.freeze(diagnostics),
    });
  }

  const localContentHash = await computeLocalIdentityHash(
    located.candidate.contentIdentity,
  );
  const expectedContentHash = located.candidate.contentIdentity.kind === 'source-record'
    ? definition.sourceBinding.contentHash
    : definition.sourceBinding.tavernObservableHash;
  const status = localContentHash === expectedContentHash
    ? 'exact' as const
    : 'modified' as const;
  const diagnostics: LocalCardManifestBindingDiagnostic[] = [];
  if (status === 'modified') {
    diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'));
  }
  if (located.candidate.enabled === null) {
    diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID'));
  }
  return Object.freeze({
    entryId: definition.entryId,
    kind: definition.kind,
    status,
    sourceIndex: located.candidate.sourceIndex,
    enabled: located.candidate.enabled,
    diagnostics: Object.freeze(diagnostics),
  });
}

function createUnsupportedCardBinding(
  snapshot: LocalSnapshotV1,
): UnsupportedLocalCardManifestBindingV1 {
  return Object.freeze({
    status: 'unsupported-card',
    coverage: snapshot.coverage,
    coreVersion: null,
    cardManifestHash: null,
    matchedNameKind: null,
    manifest: null,
    entries: Object.freeze([]),
    diagnostics: Object.freeze([diagnostic('CARD_MANIFEST_NAME_MISMATCH')]),
  });
}

/**
 * Binds one bounded local card to the reviewed CardManifests in a verified
 * Registry Index. The card name is the only Manifest identity signal; source
 * locators and hashes are consulted only after an exact name match.
 */
export async function bindLocalSnapshotToCardManifest(
  snapshot: LocalSnapshotV1,
  pinnedIndex: VerifiedPinnedRegistryIndexV1,
): Promise<LocalCardManifestBindingV1> {
  const manifests = requireVerifiedPinnedRegistryIndexV1(pinnedIndex)
    .current.cardManifests;
  const nameIndex = createCardManifestExactNameIndex(manifests);
  const nameMatch = nameIndex.find(snapshot.projection.cardName);
  if (!nameMatch) return createUnsupportedCardBinding(snapshot);

  const manifest = manifests.find((candidate) => (
    candidate.coreVersion === nameMatch.coreVersion
  ));
  if (!manifest) throw new TypeError('CardManifest exact-name index invariant failed');

  const worldbookCandidates = indexCandidates(createWorldbookCandidates(
    snapshot.projection.worldbooks,
  ));
  const regexCandidates = indexCandidates(createRegexCandidates(
    snapshot.projection.regexes,
  ));
  const [cardManifestHash, entries] = await Promise.all([
    computeCardManifestHash(cardManifestCodec.encode(manifest)),
    Promise.all(manifest.entries.map((entry) => bindManagedEntry(
      entry,
      entry.sourceBinding.sourceType === 'worldbook'
        ? worldbookCandidates
        : regexCandidates,
    ))),
  ]);

  return Object.freeze({
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: manifest.coreVersion,
    cardManifestHash,
    matchedNameKind: nameMatch.kind,
    manifest,
    entries: Object.freeze(entries),
    diagnostics: Object.freeze([]),
  });
}
