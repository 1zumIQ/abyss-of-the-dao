import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  projectWorkshopDymodRegexObservableV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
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
} from './local-snapshot';
import {
  requireVerifiedPinnedRegistryIndexV1,
  type VerifiedPinnedRegistryIndexV1,
} from './pinned-registry';

export const localManagedEntryBindingStatuses = [
  'exact',
  'alternative',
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

export type LocalRegexImplementationContentMatchV1 =
  | 'source'
  | 'generated'
  | 'modified'
  | 'unavailable';

export type LocalRegexImplementationObservationV1 =
  | Readonly<{
    kind: 'reviewed';
    componentId: string;
  }>
  | Readonly<{ kind: 'custom' | 'unavailable' }>;

type LocalRegexObservableContentV1 = Extract<
  WorkshopTavernObservableEntryV1,
  Readonly<{ kind: 'regex' }>
>['content'];

export type LocalRegexImplementationMemberBindingV1 = Readonly<{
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

export type LocalManagedEntryImplementationV1 = Readonly<{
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

export type LocalManagedEntryLocatedBindingV1 = LocalManagedEntryBindingBaseV1 & Readonly<{
  status: 'exact' | 'alternative' | 'modified' | 'unverified';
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
  regexImplementationGroups: readonly LocalRegexImplementationGroupBindingV1[];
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
  regexImplementationGroups: readonly LocalRegexImplementationGroupBindingV1[];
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
  definition: SourceBackedManagedEntryDefinitionV1,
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
  definition: SourceBackedManagedEntryDefinitionV1,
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

function regexObservableContent(
  identity: LocalEntryContentIdentityV1,
): LocalRegexObservableContentV1 | null {
  try {
    const observable = identity.kind === 'tavern-observable'
      ? identity.value
      : projectWorkshopDymodRegexObservableV1(identity.value);
    return observable.kind === 'regex' ? observable.content : null;
  } catch {
    return null;
  }
}

function manifestRegexObservableContent(
  definition:
    | SourceBackedReplacementRegexDefinitionV1
    | BuildGeneratedRegexDefinitionV1,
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

function entryOwners(
  manifest: CardManifestDataV2,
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
  manifest: CardManifestDataV2;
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
  }>> = [];
  for (const relation of reviewed.members) {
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
    pairs.push({ source, generated, sourceBinding });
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
    const contentMatch = currentContent === null
      ? 'unavailable' as const
      : observableContentEqual(currentContent, sourceContent)
      ? 'source' as const
      : observableContentEqual(currentContent, generatedContent)
        ? 'generated' as const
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
      : members.every(({ contentMatch }) => contentMatch === 'generated')
        ? Object.freeze({ kind: 'reviewed' as const, componentId: generatedComponentId })
        : Object.freeze({ kind: 'custom' as const });
  const group = Object.freeze({
    sourceComponentId,
    generatedComponentId,
    observation,
    members: Object.freeze(members),
  });

  if (structureIsExact) {
    for (const [index, pair] of pairs.entries()) {
      const member = members[index]!;
      const memberDiagnostics = member.contentMatch === 'modified'
        ? Object.freeze([
            diagnostic('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'),
            ...(member.enabled === null
              ? [diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID')]
              : []),
          ])
        : member.contentMatch === 'unavailable'
          ? pair.sourceBinding.diagnostics
          : member.enabled === null
            ? Object.freeze([diagnostic('CARD_MANIFEST_ENTRY_ENABLED_INVALID')])
            : Object.freeze([]);
      const locatedBase = member.sourceIndex === null
        ? pair.sourceBinding
        : Object.freeze({
            entryId: pair.source.entryId,
            kind: 'regex' as const,
            status: member.contentMatch === 'source'
              ? 'exact' as const
              : member.contentMatch === 'generated'
                ? 'alternative' as const
                : member.contentMatch === 'modified'
                  ? 'modified' as const
                  : 'unverified' as const,
            sourceIndex: member.sourceIndex,
            enabled: member.enabled,
            diagnostics: memberDiagnostics,
          });
      const implementationBase = Object.freeze({
        sourceComponentId,
        generatedComponentId,
      });
      implementationBindings.set(pair.source.entryId, Object.freeze({
        ...locatedBase,
        implementation: Object.freeze({
          ...implementationBase,
          role: 'source' as const,
          peerEntryId: pair.generated.entryId,
        }),
      }));
      implementationBindings.set(pair.generated.entryId, member.sourceIndex === null
        ? Object.freeze({
            entryId: pair.generated.entryId,
            kind: 'regex' as const,
            status: pair.sourceBinding.status === 'ambiguous'
              ? 'ambiguous' as const
              : 'unmatched' as const,
            sourceIndex: null,
            enabled: null,
            implementation: Object.freeze({
              ...implementationBase,
              role: 'generated' as const,
              peerEntryId: pair.source.entryId,
            }),
            diagnostics: pair.sourceBinding.diagnostics,
          })
        : Object.freeze({
            entryId: pair.generated.entryId,
            kind: 'regex' as const,
            status: member.contentMatch === 'generated'
              ? 'exact' as const
              : member.contentMatch === 'source'
                ? 'alternative' as const
                : member.contentMatch === 'modified'
                  ? 'modified' as const
                  : 'unverified' as const,
            sourceIndex: member.sourceIndex,
            enabled: member.enabled,
            implementation: Object.freeze({
              ...implementationBase,
              role: 'generated' as const,
              peerEntryId: pair.source.entryId,
            }),
            diagnostics: memberDiagnostics,
          }));
    }
  }

  return Object.freeze({
    entries: Object.freeze(input.manifest.entries.map((entry) => {
      const implementation = implementationBindings.get(entry.entryId);
      if (implementation) return implementation;
      const source = bindings.get(entry.entryId);
      if (source) return source;
      return Object.freeze({
        entryId: entry.entryId,
        kind: 'regex' as const,
        status: 'unmatched' as const,
        sourceIndex: null,
        enabled: null,
        diagnostics: Object.freeze([]),
      });
    })),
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

  const worldbookCandidateList = createWorldbookCandidates(snapshot);
  const regexCandidateList = createRegexCandidates(
    snapshot.projection.regexes,
  );
  const worldbookCandidates = indexCandidates(worldbookCandidateList);
  const regexCandidates = indexCandidates(regexCandidateList);
  const sourceEntries = manifest.entries.filter((entry): entry is
    SourceBackedManagedEntryDefinitionV1 => entry.provenance === 'source-backed');
  const [cardManifestHash, sourceBindings] = await Promise.all([
    computeCardManifestHash(cardManifestCodec.encode(manifest)),
    Promise.all(sourceEntries.map((entry) => bindManagedEntry(
      entry,
      entry.sourceBinding.sourceType === 'worldbook'
        ? worldbookCandidates
        : regexCandidates,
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
