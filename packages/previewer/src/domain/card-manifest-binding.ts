import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import {
  projectWorkshopTavernObservableV2ToV1,
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/domain/tavern';
import {
  publishedCardEnvelope,
  computeDecodedCardManifestHash,
  normalizeCardManifest,
  sourceContentHashSchema,
  type BuiltinEntryId,
  type CardBuiltinEntry,
  type CardCoreVersion,
  type CardManifestData,
  type PublishedCardManifest,
  type CardSourceType,
  type PersistedCardManifestEnvelope,
  type SourceContentHash,
} from '@daoyuan/domain/card-manifest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  createCardManifestExactNameIndex,
  type CardManifestExactNameMatch,
} from '@daoyuan/rules/card-manifest-integrity';

import { isRecord } from './bounded-json';
import {
  localRegexSourceLocatorSchema,
  hasIncompleteCharacterScriptObservationV1,
  localWorldbookSourceLocatorSchema,
  type LocalEntryContentIdentityV1,
  type LocalRegexProjectionV1,
  type LocalSnapshotV1,
} from './local-snapshot';
import type { VerifiedPinnedRegistryIndexV1 } from './pinned-registry';

/**
 * How a built-in entry of the exact card was found on the captured card.
 * `modified` compares with the published original only; installed in-place
 * replacements are judged against their expected content separately.
 */
export type LocalManagedEntryBindingStatus =
  | 'exact'
  | 'modified'
  | 'unverified'
  | 'unreadable'
  | 'unavailable'
  | 'ambiguous'
  | 'unmatched';

type LocalCardManifestBindingDiagnosticCode =
  | 'CARD_MANIFEST_NAME_MISMATCH'
  | 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'
  | 'CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED'
  | 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING'
  | 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'
  | 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED'
  | 'CARD_MANIFEST_ENTRY_ENABLED_INVALID';

export type LocalCardManifestLocatorEvidenceV1 = Readonly<{
  entryId: string;
  sourceType: CardSourceType;
  expected: Readonly<{ sourceId: string | number; sourceName: string }>;
  candidates: readonly Readonly<{
    sourceIndex: number;
    sourceId: string | number | null;
    sourceName: string | null;
  }>[];
}>;

export type LocalCardManifestBindingDiagnostic = Readonly<{
  code: LocalCardManifestBindingDiagnosticCode;
  locatorEvidence?: LocalCardManifestLocatorEvidenceV1;
}>;

type LocalManagedEntryBindingBaseV1 = Readonly<{
  entryId: BuiltinEntryId;
  kind: CardBuiltinEntry['kind'];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

type LocalManagedEntryLocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'exact' | 'modified' | 'unverified';
  sourceIndex: number;
  enabled: boolean | null;
}>;

type LocalManagedEntryUnlocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'ambiguous' | 'unmatched' | 'unreadable' | 'unavailable';
  sourceIndex: null;
  enabled: null;
}>;

export type LocalManagedEntryBindingV1 =
  | LocalManagedEntryLocatedBindingV1
  | LocalManagedEntryUnlocatedBindingV1;

type ExactLocalCardManifestBindingV1 = Readonly<{
  status: 'exact';
  coverage: WorkshopTavernSnapshotCoverageV1;
  coreVersion: CardCoreVersion;
  cardManifestHash: SourceContentHash;
  matchedNameKind: 'formal' | 'alias';
  /** The exact card as one core, normalized after its published hash was taken. */
  manifest: CardManifestData;
  entries: readonly LocalManagedEntryBindingV1[];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

type UnsupportedLocalCardManifestBindingV1 = Readonly<{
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

type PreparedLocalCardManifestV1 = Readonly<{
  manifest: CardManifestData;
  loadCardManifestHash(): Promise<SourceContentHash>;
}>;

export type PreparedLocalCardManifestCatalogV1 = Readonly<{
  findName(name: unknown): CardManifestExactNameMatch | undefined;
  getManifest(coreVersion: string): PreparedLocalCardManifestV1 | undefined;
}>;

type LocalSourceCandidate = Readonly<{
  sourceIndex: number;
  sourceId: number | string | null;
  sourceName: string | null;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1;
}>;

type LocalSourceCandidateIndex = Readonly<{
  byId: ReadonlyMap<number | string, readonly LocalSourceCandidate[]>;
}>;

type SourceBackedManagedEntryDefinitionV1 = CardBuiltinEntry;

const utf8Encoder = new TextEncoder();
// The collator String#localeCompare(_, 'en') would build for each comparison.
const entryIdCollator = new Intl.Collator('en');

const diagnostic = (
  code: LocalCardManifestBindingDiagnosticCode,
  locatorEvidence?: LocalCardManifestLocatorEvidenceV1,
): LocalCardManifestBindingDiagnostic => Object.freeze({
  code,
  ...(locatorEvidence === undefined ? {} : { locatorEvidence }),
});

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
  snapshot: LocalSnapshotV1,
): readonly LocalSourceCandidate[] {
  const sources = snapshot.tavern?.worldbookSources ?? null;
  return snapshot.projection.worldbooks.flatMap((projection) => {
    // CardManifest locators belong to the card's primary Worldbook. Managed
    // Worldbooks use independent UID namespaces and are bound by the ledger.
    if (
      sources !== null
      && sources[projection.sourceIndex]?.source !== 'primary'
    ) return [];
    const sourceRecord = projection.contentIdentity.kind === 'source-record'
      && isRecord(projection.contentIdentity.value)
      ? projection.contentIdentity.value
      : null;
    return [Object.freeze({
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
    })];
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
  for (const candidate of candidates) {
    appendCandidate(byId, candidate.sourceId, candidate);
  }
  for (const values of byId.values()) Object.freeze(values);
  return Object.freeze({ byId });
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
      : workshopTavernObservableHashPayloadV1(
          projectWorkshopTavernObservableV2ToV1(identity.value),
        ),
  );
  const bytes = utf8Encoder.encode(canonical);
  return sourceContentHashSchema.parse(`sha256:${await digestSha256Hex(bytes)}`);
}

/**
 * SillyTavern stores `delayUntilRecursion: true` for a checked delay without a
 * level, from card import or its editor. Tavern Helper reads that as no delay
 * and writes it back as `false`, so a Worldbook round trip through its
 * helpers disables the first-level recursion delay without touching the entry
 * text. An observed entry that matches its published hash once that delay is
 * restored differs from the built-in only in that delay among the fields the
 * published hash covers. The hash omits V2-only settings such as groups,
 * outlets and match flags, so this cannot prove those settings are unchanged.
 */
async function isOnlyRecursionDelayCleared(
  identity: LocalEntryContentIdentityV1,
  expectedContentHash: SourceContentHash,
): Promise<boolean> {
  if (
    identity.kind !== 'tavern-observable'
    || identity.value.kind !== 'worldbook'
    || identity.value.content.recursion.delayUntil !== null
  ) {
    return false;
  }
  const { content } = identity.value;
  const restored = await computeLocalIdentityHash({
    kind: 'tavern-observable',
    value: {
      ...identity.value,
      content: { ...content, recursion: { ...content.recursion, delayUntil: 1 } },
    },
  });
  return restored === expectedContentHash;
}

function locateCandidate(
  definition: SourceBackedManagedEntryDefinitionV1,
  candidates: LocalSourceCandidateIndex,
): (Readonly<{
  status: 'located';
  candidate: LocalSourceCandidate;
}> | Readonly<{
  status: 'ambiguous' | 'unmatched';
}>) & Readonly<{ locatorEvidence: LocalCardManifestLocatorEvidenceV1 }> {
  const binding = definition.sourceBinding;
  // Physical IDs locate entries within the already identified card version.
  // Display names are observable content, not additional identity evidence.
  const evidenceCandidates = candidates.byId.get(binding.sourceId) ?? [];
  const locatorEvidence: LocalCardManifestLocatorEvidenceV1 = Object.freeze({
    entryId: definition.entryId,
    sourceType: binding.sourceType,
    expected: Object.freeze({ sourceId: binding.sourceId, sourceName: binding.sourceName }),
    candidates: Object.freeze(evidenceCandidates.map(({ sourceIndex, sourceId, sourceName }) => (
      Object.freeze({ sourceIndex, sourceId, sourceName })
    ))),
  });
  if (evidenceCandidates.length === 1) {
    return { status: 'located', candidate: evidenceCandidates[0]!, locatorEvidence };
  }
  if (evidenceCandidates.length > 0) return { status: 'ambiguous', locatorEvidence };
  return { status: 'unmatched', locatorEvidence };
}

async function bindManagedEntry(
  definition: SourceBackedManagedEntryDefinitionV1,
  candidates: LocalSourceCandidateIndex,
  scriptReadFailure: 'unreadable' | 'unavailable' | null = null,
  incompleteScriptObservation = false,
): Promise<LocalManagedEntryBindingV1> {
  const located = locateCandidate(definition, candidates);
  if (scriptReadFailure !== null || (incompleteScriptObservation && located.status === 'unmatched')) {
    return Object.freeze({ entryId: definition.entryId, kind: definition.kind,
      status: scriptReadFailure ?? 'unavailable', sourceIndex: null, enabled: null, diagnostics: [] });
  }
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
        located.locatorEvidence,
      )]),
    });
  }

  const { contentIdentity, enabled, sourceIndex } = located.candidate;
  // Script contentHash covers the entire Helper record, including its
  // published default. A player's live switch never changes the original.
  const comparisonIdentity = definition.sourceBinding.sourceType === 'script'
    && contentIdentity.kind === 'source-record' && isRecord(contentIdentity.value)
    ? { ...contentIdentity, value: { ...contentIdentity.value, enabled: definition.defaultEnabled } }
    : contentIdentity;
  const expectedContentHash = contentIdentity.kind === 'source-record'
    ? definition.sourceBinding.contentHash
    : definition.sourceBinding.tavernObservableHash;
  const diagnostics: LocalCardManifestBindingDiagnostic[] = [];
  let status: LocalManagedEntryLocatedBindingV1['status'] = 'exact';
  if (expectedContentHash === undefined) {
    status = 'unverified';
    diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING', located.locatorEvidence));
  } else if (await computeLocalIdentityHash(comparisonIdentity) !== expectedContentHash) {
    status = 'modified';
    diagnostics.push(diagnostic(
      await isOnlyRecursionDelayCleared(contentIdentity, expectedContentHash)
        ? 'CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED'
        : 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      located.locatorEvidence,
    ));
  }
  if (enabled === null) {
    diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID', located.locatorEvidence));
  }
  return Object.freeze({
    entryId: definition.entryId,
    kind: definition.kind,
    status,
    sourceIndex,
    enabled,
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
 * The Registry Index carries each exact card's manifest exactly as published.
 * Its identity is the hash of that envelope; only afterwards is it read as
 * the single core, which never feeds a hash.
 */
export function publishedLocalCardManifestEnvelopeV1(
  manifest: PublishedCardManifest,
): PersistedCardManifestEnvelope {
  return publishedCardEnvelope(manifest);
}

const normalizedCardManifests = new WeakMap<PublishedCardManifest, CardManifestData>();

/** The single-core model of one verified Index manifest, normalized once per manifest. */
export function localCardCoreOfManifestV1(manifest: PublishedCardManifest): CardManifestData {
  const cached = normalizedCardManifests.get(manifest);
  if (cached !== undefined) return cached;
  const normalized = normalizeCardManifest(publishedLocalCardManifestEnvelopeV1(manifest));
  normalizedCardManifests.set(manifest, normalized);
  return normalized;
}

function prepareLocalCardManifestV1(
  published: PublishedCardManifest,
): PreparedLocalCardManifestV1 {
  let cardManifestHashPromise: Promise<SourceContentHash> | undefined;
  return Object.freeze({
    manifest: localCardCoreOfManifestV1(published),
    loadCardManifestHash(): Promise<SourceContentHash> {
      cardManifestHashPromise ??= Promise.resolve().then(() => (
        computeDecodedCardManifestHash(publishedLocalCardManifestEnvelopeV1(published))
      ));
      return cardManifestHashPromise;
    },
  });
}

/**
 * Prepares immutable Registry-derived CardManifest lookups for one pinned
 * Registry/session. Snapshot-derived candidates and hashes remain per import.
 */
export function prepareLocalCardManifestCatalogV1(
  pinnedIndex: VerifiedPinnedRegistryIndexV1,
): PreparedLocalCardManifestCatalogV1 {
  const manifests = pinnedIndex.current.cardManifests;
  const nameIndex = createCardManifestExactNameIndex(manifests);
  const manifestsByCoreVersion = new Map<string, PreparedLocalCardManifestV1>(
    manifests.map((manifest) => [
      manifest.coreVersion,
      prepareLocalCardManifestV1(manifest),
    ]),
  );

  return Object.freeze({
    findName(name: unknown): CardManifestExactNameMatch | undefined {
      return nameIndex.find(name);
    },
    getManifest(coreVersion: string): PreparedLocalCardManifestV1 | undefined {
      return manifestsByCoreVersion.get(coreVersion);
    },
  });
}

/**
 * Binds one bounded local card to a prepared, verified Registry catalog. The
 * card name is the only Manifest identity signal; source locators and hashes
 * are consulted only after an exact name match.
 */
export async function bindLocalSnapshotToCardManifest(
  snapshot: LocalSnapshotV1,
  catalog: PreparedLocalCardManifestCatalogV1,
): Promise<LocalCardManifestBindingV1> {
  const nameMatch = catalog.findName(snapshot.projection.cardName);
  if (!nameMatch) return createUnsupportedCardBinding(snapshot);

  const preparedManifest = catalog.getManifest(nameMatch.coreVersion);
  if (!preparedManifest) {
    throw new TypeError('CardManifest exact-name index invariant failed');
  }
  const { manifest } = preparedManifest;

  const worldbookCandidateList = createWorldbookCandidates(snapshot);
  const regexCandidateList = createRegexCandidates(snapshot.projection.regexes);
  const scriptCandidates = indexCandidates(snapshot.projection.scripts.map((projection) => ({
    sourceIndex: projection.sourceIndex, sourceId: projection.locator.sourceId,
    sourceName: projection.locator.sourceName, enabled: projection.enabled,
    contentIdentity: projection.contentIdentity,
  })));
  const worldbookCandidates = indexCandidates(worldbookCandidateList);
  const regexCandidates = indexCandidates(regexCandidateList);
  const sourceEntries = manifest.entries;
  const [cardManifestHash, sourceBindings] = await Promise.all([
    preparedManifest.loadCardManifestHash(),
    Promise.all(sourceEntries.map((entry) => bindManagedEntry(
      entry,
      entry.sourceBinding.sourceType === 'worldbook'
        ? worldbookCandidates
        : entry.sourceBinding.sourceType === 'script' ? scriptCandidates : regexCandidates,
      entry.kind !== 'script' ? null : !snapshot.coverage.characterScripts ? 'unavailable'
        : (snapshot.scriptIssues ?? []).some(item => item.id === entry.sourceBinding.sourceId) ? 'unreadable' : null,
      entry.kind === 'script' && hasIncompleteCharacterScriptObservationV1(snapshot),
    ))),
  ]);
  return Object.freeze({
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: manifest.coreVersion,
    cardManifestHash,
    matchedNameKind: nameMatch.kind,
    manifest,
    entries: Object.freeze([...sourceBindings].sort((left, right) => (
      entryIdCollator.compare(left.entryId, right.entryId)
    ))),
    diagnostics: Object.freeze([]),
  });
}
