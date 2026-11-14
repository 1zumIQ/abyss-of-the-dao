import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernObservableV2ToV1,
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/domain/tavern';
import {
  upgradeWorkshopCharacterPoolSupersededRegex,
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  projectWorkshopDymodRegexObservableV2,
} from '@daoyuan/rules/tavern-projection';
import {
  cardManifestCodec,
  computeCardManifestHash,
  sourceContentHashSchema,
  type BuiltinEntryId,
  type CardCoreVersion,
  type CardManifestDataV1,
  type CardSourceType,
  type ManagedEntryDefinitionV1,
  type SourceContentHash,
} from '@daoyuan/domain/card-manifest';
import {
  canonicalizeJson,
} from '@daoyuan/schema/canonical-json';
import {
  createCardManifestExactNameIndex,
  type CardManifestExactNameMatch,
} from '@daoyuan/rules/card-manifest-integrity';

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
 * `outdated` is a Workshop-generated body that exactly equals an earlier
 * reviewed form of its Manifest entry, which an apply upgrades in place.
 */
export type LocalManagedEntryBindingStatus =
  | 'exact'
  | 'outdated'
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

type LocalRegexImplementationContentMatchV1 =
  | 'source'
  | 'generated'
  /** An earlier reviewed generated form whose upgrade is the Manifest's. */
  | 'superseded'
  | 'modified'
  | 'unavailable';

type LocalRegexImplementationObservationV1 =
  | Readonly<{
    kind: 'reviewed' | 'custom';
    componentId: string;
  }>
  | Readonly<{ kind: 'unavailable' }>;

type LocalRegexObservableContentV1 = Extract<
  WorkshopTavernObservableEntryV2,
  Readonly<{ kind: 'regex' }>
>['content'];

type LocalRegexImplementationMemberBindingV1 = Readonly<{
  sourceEntryId: BuiltinEntryId;
  generatedEntryId: BuiltinEntryId;
  sourceIndex: number | null;
  enabled: boolean | null;
  currentContent: LocalRegexObservableContentV1 | null;
  contentMatch: LocalRegexImplementationContentMatchV1;
}>;

export type LocalRegexImplementationGroupBindingV1 = Readonly<{
  sourceComponentId: string;
  generatedComponentId: string;
  observation: LocalRegexImplementationObservationV1;
  members: readonly LocalRegexImplementationMemberBindingV1[];
}>;

type LocalManagedEntryImplementationV1 = Readonly<{
  sourceComponentId: string;
  generatedComponentId: string;
  role: 'source' | 'generated';
  peerEntryId: BuiltinEntryId;
}>;

type LocalManagedEntryBindingBaseV1 = Readonly<{
  entryId: BuiltinEntryId;
  kind: ManagedEntryDefinitionV1['kind'];
  implementation?: LocalManagedEntryImplementationV1;
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

type LocalManagedEntryLocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'exact' | 'outdated' | 'modified' | 'unverified';
  sourceIndex: number;
  enabled: boolean | null;
}>;

type LocalManagedEntryUnlocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'ambiguous' | 'unmatched' | 'unreadable' | 'unavailable';
  sourceIndex: null;
  enabled: null;
}>;

type LocalManagedEntryBindingV1 =
  | LocalManagedEntryLocatedBindingV1
  | LocalManagedEntryUnlocatedBindingV1;

type ExactLocalCardManifestBindingV1 = Readonly<{
  status: 'exact';
  coverage: WorkshopTavernSnapshotCoverageV1;
  coreVersion: CardCoreVersion;
  cardManifestHash: SourceContentHash;
  matchedNameKind: 'formal' | 'alias';
  manifest: CardManifestDataV1;
  entries: readonly LocalManagedEntryBindingV1[];
  regexImplementationGroups: readonly LocalRegexImplementationGroupBindingV1[];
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
  regexImplementationGroups: readonly LocalRegexImplementationGroupBindingV1[];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}>;

export type LocalCardManifestBindingV1 =
  | ExactLocalCardManifestBindingV1
  | UnsupportedLocalCardManifestBindingV1;

type PreparedLocalCardManifestV1 = Readonly<{
  manifest: CardManifestDataV1;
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

type SourceBackedManagedEntryDefinitionV1 = Extract<
  ManagedEntryDefinitionV1,
  Readonly<{ provenance: 'source-backed' }>
>;

type SourceBackedRegexDefinitionV1 = Extract<
  SourceBackedManagedEntryDefinitionV1,
  Readonly<{ kind: 'regex' }>
>;

type SourceBackedReplacementRegexDefinitionV1 =
  SourceBackedRegexDefinitionV1
  & Readonly<{
    tavernRegex: NonNullable<SourceBackedRegexDefinitionV1['tavernRegex']>;
  }>;

type BuildGeneratedRegexDefinitionV1 = Extract<
  ManagedEntryDefinitionV1,
  Readonly<{ provenance: 'build-generated' }>
>;

function isReplacementSourceRegex(
  definition: SourceBackedRegexDefinitionV1,
): definition is SourceBackedReplacementRegexDefinitionV1 {
  return definition.tavernRegex !== undefined;
}

const diagnostic = (
  code: LocalCardManifestBindingDiagnosticCode,
  locatorEvidence?: LocalCardManifestLocatorEvidenceV1,
): LocalCardManifestBindingDiagnostic => Object.freeze({
  code,
  ...(locatorEvidence === undefined ? {} : { locatorEvidence }),
});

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
  const bytes = new TextEncoder().encode(canonical);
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
  expectedContentHash: SourceContentHash | undefined,
): Promise<boolean> {
  if (
    expectedContentHash === undefined
    || identity.kind !== 'tavern-observable'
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

  if (
    located.candidate.contentIdentity.kind === 'tavern-observable'
    && definition.sourceBinding.tavernObservableHash === undefined
  ) {
    const diagnostics: LocalCardManifestBindingDiagnostic[] = [
      diagnostic('CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING', located.locatorEvidence),
    ];
    if (located.candidate.enabled === null) {
      diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID', located.locatorEvidence));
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
    diagnostics.push(diagnostic(
      await isOnlyRecursionDelayCleared(located.candidate.contentIdentity, expectedContentHash)
        ? 'CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED'
        : 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      located.locatorEvidence,
    ));
  }
  if (located.candidate.enabled === null) {
    diagnostics.push(diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID', located.locatorEvidence));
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

function regexObservableContent(
  identity: LocalEntryContentIdentityV1,
): LocalRegexObservableContentV1 | null {
  try {
    const observable = identity.kind === 'tavern-observable'
      ? identity.value
      : projectWorkshopDymodRegexObservableV2(identity.value);
    return observable.kind === 'regex' ? observable.content : null;
  } catch {
    return null;
  }
}

function manifestRegexObservableContent(
  definition: Readonly<{
    tavernRegex: BuildGeneratedRegexDefinitionV1['tavernRegex'];
  }>,
): LocalRegexObservableContentV1 {
  const observable = projectWorkshopTavernRegexObservableV1(
    definition.tavernRegex,
  );
  if (observable.kind !== 'regex') {
    throw new TypeError('CardManifest Regex observable projection invariant failed');
  }
  return observable.content;
}

function observableContentEqual(
  left: LocalRegexObservableContentV1 | null,
  right: LocalRegexObservableContentV1,
): boolean {
  return left !== null && canonicalizeJson(left) === canonicalizeJson(right);
}

function customRegexCarrierComponentId(
  members: readonly LocalRegexImplementationMemberBindingV1[],
  sourceComponentId: string,
  generatedComponentId: string,
): string {
  const sourceMatches = members.filter(({ contentMatch }) => (
    contentMatch === 'source'
  )).length;
  const generatedMatches = members.filter(({ contentMatch }) => (
    contentMatch === 'generated' || contentMatch === 'superseded'
  )).length;
  return generatedMatches > sourceMatches
    ? generatedComponentId
    : sourceComponentId;
}

function entryOwners(
  manifest: CardManifestDataV1,
): ReadonlyMap<BuiltinEntryId, readonly string[]> {
  const owners = new Map<BuiltinEntryId, string[]>();
  for (const component of manifest.components) {
    for (const entryId of component.memberEntryIds) {
      const entryOwners = owners.get(entryId) ?? [];
      entryOwners.push(component.id);
      owners.set(entryId, entryOwners);
    }
  }
  return owners;
}

function hasExactMembers(
  actual: readonly string[],
  expected: readonly string[],
): boolean {
  return actual.length === expected.length
    && new Set(actual).size === expected.length
    && expected.every((entryId) => actual.includes(entryId));
}

function bindRegexImplementationGroups(input: Readonly<{
  manifest: CardManifestDataV1;
  sourceBindings: readonly LocalManagedEntryBindingV1[];
  regexCandidates: readonly LocalSourceCandidate[];
}>): Readonly<{
  entries: readonly LocalManagedEntryBindingV1[];
  groups: readonly LocalRegexImplementationGroupBindingV1[];
  diagnostics: readonly LocalCardManifestBindingDiagnostic[];
}> {
  const definitions = new Map(input.manifest.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const bindings = new Map(input.sourceBindings.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const candidates = new Map(input.regexCandidates.map((candidate) => (
    [candidate.sourceIndex, candidate] as const
  )));
  const owners = entryOwners(input.manifest);
  const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const sourceComponentId = reviewed.componentIds.legacy;
  const generatedComponentId = reviewed.componentIds.workshop;
  const sourceComponent = input.manifest.components.find(
    ({ id }) => id === sourceComponentId,
  );
  const generatedComponent = input.manifest.components.find(
    ({ id }) => id === generatedComponentId,
  );
  const generatedDefinitions = input.manifest.entries.filter(
    (entry): entry is BuildGeneratedRegexDefinitionV1 => (
      entry.provenance === 'build-generated'
    ),
  );
  const hasImplementationSurface = generatedDefinitions.length > 0
    || sourceComponent !== undefined
    || generatedComponent !== undefined;
  if (!hasImplementationSurface) {
    return Object.freeze({
      entries: input.sourceBindings,
      groups: Object.freeze([]),
      diagnostics: Object.freeze([]),
    });
  }

  const pairs: Array<Readonly<{
    source: SourceBackedReplacementRegexDefinitionV1;
    generated: BuildGeneratedRegexDefinitionV1;
    sourceBinding: LocalManagedEntryBindingV1;
    slotIndex: number;
  }>> = [];
  for (const [slotIndex, relation] of reviewed.members.entries()) {
    const source = definitions.get(relation.sourceEntryId);
    const generated = definitions.get(relation.generatedEntryId);
    const sourceBinding = bindings.get(relation.sourceEntryId);
    if (
      source?.provenance !== 'source-backed'
      || source.kind !== 'regex'
      || !isReplacementSourceRegex(source)
      || generated?.provenance !== 'build-generated'
      || generated.derivedFromEntryId !== relation.sourceEntryId
      || !sourceBinding
    ) {
      continue;
    }
    pairs.push({ source, generated, sourceBinding, slotIndex });
  }

  const reviewedSourceEntryIds = reviewed.members.map(({ sourceEntryId }) => (
    sourceEntryId
  ));
  const reviewedGeneratedEntryIds = reviewed.members.map(({ generatedEntryId }) => (
    generatedEntryId
  ));
  const structureIsExact = sourceComponent !== undefined
    && generatedComponent !== undefined
    && hasExactMembers(sourceComponent.memberEntryIds, reviewedSourceEntryIds)
    && hasExactMembers(generatedComponent.memberEntryIds, reviewedGeneratedEntryIds)
    && hasExactMembers(
      generatedDefinitions.map(({ entryId }) => entryId),
      reviewedGeneratedEntryIds,
    )
    && reviewed.members.every(({ sourceEntryId, generatedEntryId }) => (
      owners.get(sourceEntryId)?.length === 1
      && owners.get(sourceEntryId)?.[0] === sourceComponentId
      && owners.get(generatedEntryId)?.length === 1
      && owners.get(generatedEntryId)?.[0] === generatedComponentId
    ))
    && pairs.length === reviewed.members.length;

  const implementationBindings = new Map<BuiltinEntryId, LocalManagedEntryBindingV1>();
  const members = pairs.map((pair): LocalRegexImplementationMemberBindingV1 => {
    const located = typeof pair.sourceBinding.sourceIndex === 'number'
      ? candidates.get(pair.sourceBinding.sourceIndex) ?? null
      : null;
    const currentContent = located === null
      ? null
      : regexObservableContent(located.contentIdentity);
    const sourceContent = manifestRegexObservableContent(pair.source);
    const generatedContent = manifestRegexObservableContent(pair.generated);
    // Cards that installed the implementation before its replacement was
    // revised carry the source Regex with that earlier replacement. Only those
    // exact bytes are an earlier reviewed form; any other edit is the user's.
    const supersededMatch = currentContent !== null
      && workshopCharacterPoolSupersededReplaceStrings(
        input.manifest.coreVersion,
        pair.slotIndex,
      ).some((replaceString) => observableContentEqual(
        currentContent,
        manifestRegexObservableContent({
          tavernRegex: { ...pair.source.tavernRegex, replaceString },
        }),
      ));
    const upgraded = supersededMatch && currentContent !== null
      ? upgradeWorkshopCharacterPoolSupersededRegex(pair.slotIndex, currentContent)
      : null;
    const contentMatch = currentContent === null
      ? 'unavailable' as const
      : observableContentEqual(currentContent, sourceContent)
        ? 'source' as const
        : observableContentEqual(currentContent, generatedContent)
          ? 'generated' as const
          : supersededMatch
            // A Manifest whose generated body is not that upgrade keeps the
            // earlier recognition: reviewed, with nothing to upgrade to.
            ? observableContentEqual(upgraded, generatedContent)
              ? 'superseded' as const
              : 'generated' as const
            : 'modified' as const;
    return Object.freeze({
      sourceEntryId: pair.source.entryId,
      generatedEntryId: pair.generated.entryId,
      sourceIndex: located?.sourceIndex ?? null,
      enabled: located?.enabled ?? null,
      currentContent,
      contentMatch,
    });
  });
  const sourceIndexes = members.flatMap(({ sourceIndex }) => (
    sourceIndex === null ? [] : [sourceIndex]
  ));
  const addressable = structureIsExact
    && members.every(({ sourceIndex, currentContent, enabled }) => (
      sourceIndex !== null && currentContent !== null && enabled !== null
    ))
    && new Set(sourceIndexes).size === reviewed.members.length;
  const observation: LocalRegexImplementationObservationV1 = !addressable
    ? Object.freeze({ kind: 'unavailable' as const })
    : members.every(({ contentMatch }) => contentMatch === 'source')
      ? Object.freeze({ kind: 'reviewed' as const, componentId: sourceComponentId })
      : members.every(({ contentMatch }) => (
        contentMatch === 'generated' || contentMatch === 'superseded'
      ))
        ? Object.freeze({ kind: 'reviewed' as const, componentId: generatedComponentId })
        : Object.freeze({
            kind: 'custom' as const,
            componentId: customRegexCarrierComponentId(
              members,
              sourceComponentId,
              generatedComponentId,
            ),
          });
  const group = Object.freeze({
    sourceComponentId,
    generatedComponentId,
    observation,
    members: Object.freeze(members),
  });

  const selectedComponentId = observation.kind === 'unavailable'
    ? null
    : observation.componentId;
  if (selectedComponentId !== null) {
    for (const [index, pair] of pairs.entries()) {
      const member = members[index]!;
      const implementationBase = Object.freeze({
        sourceComponentId,
        generatedComponentId,
      });
      if (selectedComponentId === sourceComponentId) {
        const contentModified = member.contentMatch !== 'source';
        implementationBindings.set(pair.source.entryId, Object.freeze({
          entryId: pair.source.entryId,
          kind: 'regex' as const,
          status: contentModified ? 'modified' as const : 'exact' as const,
          sourceIndex: member.sourceIndex!,
          enabled: member.enabled,
          implementation: Object.freeze({
            ...implementationBase,
            role: 'source' as const,
            peerEntryId: pair.generated.entryId,
          }),
          diagnostics: Object.freeze([
            ...(contentModified
              ? [diagnostic('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED')]
              : []),
            ...(member.enabled === null
              ? [diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID')]
              : []),
          ]),
        }));
      } else {
        const contentModified = member.contentMatch !== 'generated'
          && member.contentMatch !== 'superseded';
        implementationBindings.set(pair.generated.entryId, Object.freeze({
          entryId: pair.generated.entryId,
          kind: 'regex' as const,
          status: contentModified
            ? 'modified' as const
            : member.contentMatch === 'superseded'
              ? 'outdated' as const
              : 'exact' as const,
          sourceIndex: member.sourceIndex!,
          enabled: member.enabled,
          implementation: Object.freeze({
            ...implementationBase,
            role: 'generated' as const,
            peerEntryId: pair.source.entryId,
          }),
          diagnostics: Object.freeze([
            ...(contentModified
              ? [diagnostic('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED')]
              : []),
            ...(member.enabled === null
              ? [diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID')]
              : []),
          ]),
        }));
      }
    }
  }

  const implementationEntryIds = new Set<string>(reviewed.members.flatMap((member) => [
    member.sourceEntryId,
    member.generatedEntryId,
  ]));
  return Object.freeze({
    entries: Object.freeze([
      ...input.sourceBindings.filter(({ entryId }) => (
        observation.kind === 'unavailable' || !implementationEntryIds.has(entryId)
      )),
      ...implementationBindings.values(),
    ].sort((left, right) => left.entryId.localeCompare(right.entryId, 'en'))),
    groups: Object.freeze([group]),
    diagnostics: Object.freeze([]),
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
    regexImplementationGroups: Object.freeze([]),
    diagnostics: Object.freeze([diagnostic('CARD_MANIFEST_NAME_MISMATCH')]),
  });
}

function prepareLocalCardManifestV1(
  manifest: CardManifestDataV1,
): PreparedLocalCardManifestV1 {
  let cardManifestHashPromise: Promise<SourceContentHash> | undefined;
  return Object.freeze({
    manifest,
    loadCardManifestHash(): Promise<SourceContentHash> {
      cardManifestHashPromise ??= Promise.resolve().then(() => (
        computeCardManifestHash(cardManifestCodec.encode(manifest))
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
  const regexCandidateList = createRegexCandidates(
    snapshot.projection.regexes,
  );
  const scriptCandidates = indexCandidates(snapshot.projection.scripts.map((projection) => ({
    sourceIndex: projection.sourceIndex, sourceId: projection.locator.sourceId,
    sourceName: projection.locator.sourceName, enabled: projection.enabled,
    contentIdentity: projection.contentIdentity,
  })));
  const worldbookCandidates = indexCandidates(worldbookCandidateList);
  const regexCandidates = indexCandidates(regexCandidateList);
  const sourceEntries = manifest.entries.filter((entry): entry is
    SourceBackedManagedEntryDefinitionV1 => entry.provenance === 'source-backed');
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
  const implementationProjection = bindRegexImplementationGroups({
    manifest,
    sourceBindings,
    regexCandidates: regexCandidateList,
  });

  return Object.freeze({
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: manifest.coreVersion,
    cardManifestHash,
    matchedNameKind: nameMatch.kind,
    manifest,
    entries: implementationProjection.entries,
    regexImplementationGroups: implementationProjection.groups,
    diagnostics: implementationProjection.diagnostics,
  });
}
