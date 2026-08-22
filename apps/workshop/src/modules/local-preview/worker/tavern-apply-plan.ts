import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernApplyPlanSchemaV1,
  type WorkshopTavernBuiltinRegexChangeV1,
  type WorkshopTavernApplyPlanV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  workshopReleaseDocumentPersistedSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

import type {
  HydratedReleaseDocumentClosureV1,
} from '@/modules/local-preview/domain/release-document-closure';
import type {
  InstalledPackageRecognitionV1,
} from '@/modules/local-preview/domain/installed-package-recognition';
import type {
  LocalCardManifestBindingV1,
  LocalRegexImplementationGroupBindingV1,
} from '@/modules/local-preview/domain/card-manifest-binding';
import type {
  LocalPreviewProposalStateV1,
} from '@/modules/local-preview/domain/proposal';
import type {
  LocalSnapshotV1,
} from '@/modules/local-preview/domain/local-snapshot';
import type {
  RegistryIndex,
  RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';

import {
  workshopTavernApplyPlanWorkerResponseSchemaV1,
  type WorkshopTavernApplyPlanFailureReasonV1,
  type WorkshopTavernApplyPlanWorkerResponseV1,
} from './tavern-apply-protocol';

type TavernPlanInput = Readonly<{
  requestId: string;
  snapshotId: string;
  sessionRevision: number;
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: RegistryIndex;
  binding: LocalCardManifestBindingV1;
  snapshot: LocalSnapshotV1;
  recognition: InstalledPackageRecognitionV1;
  proposal: LocalPreviewProposalStateV1;
  closure: HydratedReleaseDocumentClosureV1;
}>;

export class WorkshopTavernApplyPlanFailure extends Error {
  constructor(readonly reason: WorkshopTavernApplyPlanFailureReasonV1) {
    super('Workshop Tavern apply plan is invalid');
    this.name = 'WorkshopTavernApplyPlanFailure';
  }
}

function planFailure(reason: WorkshopTavernApplyPlanFailureReasonV1): never {
  throw new WorkshopTavernApplyPlanFailure(reason);
}

function withPlanFailureReason<Result>(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
  create: () => Result,
): Result {
  try {
    return create();
  } catch (error) {
    if (error instanceof WorkshopTavernApplyPlanFailure) throw error;
    return planFailure(reason);
  }
}

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return canonicalizeJson(left) === canonicalizeJson(right);
  } catch {
    return false;
  }
}

function installationReleaseIsUnchanged(
  input: TavernPlanInput,
  release: WorkshopTavernApplyPlanV1['packages'][number]['release'],
  proposedEntries: WorkshopTavernApplyPlanV1['packages'][number]['entries'],
): boolean {
  const installed = input.snapshot.tavern?.installation?.packages.find(
    (candidate) => (
      candidate.packageId === release.packageId
      && candidate.version === release.version
    ),
  );
  if (
    installed === undefined
    || installed.artifactSha256 !== release.artifact.sha256
    || installed.releaseDocumentSha256 !== release.releaseDocumentSha256
  ) {
    return false;
  }
  return proposedEntries.every((entry) => {
    const installedEntries = installed.entries.filter(
      ({ entryId }) => entryId === entry.entryId,
    );
    const installedEntry = installedEntries[0];
    if (installedEntries.length !== 1 || installedEntry?.kind !== entry.kind) {
      return false;
    }
    if (entry.kind === 'regex') {
      return installedEntry.kind === 'regex' && installedEntry.regexId === entry.regexId;
    }
    return installedEntry.kind !== 'regex'
      && installedEntry.displayName === entry.displayName
      && sameJson(installedEntry.images, entry.images);
  });
}

function currentRegexIds(input: TavernPlanInput): ReadonlyMap<string, string> {
  const ids = new Map<string, string>();
  for (const release of input.recognition.releases) {
    for (const entry of release.entries) {
      const regexSources = entry.sources.filter(({ kind }) => kind === 'regex');
      if (regexSources.length === 0) continue;
      if (regexSources.length !== 1) {
        throw new TypeError('Workshop Tavern Regex ownership is ambiguous');
      }
      const projection = input.snapshot.projection.regexes[
        regexSources[0]!.sourceIndex
      ];
      if (!projection?.locator) {
        throw new TypeError('Workshop Tavern Regex locator is unavailable');
      }
      const key = `${release.packageId}\u0000${entry.entryId}`;
      const prior = ids.get(key);
      if (prior !== undefined && prior !== projection.locator.sourceId) {
        throw new TypeError('Workshop Tavern Regex identity is contradictory');
      }
      ids.set(key, projection.locator.sourceId);
    }
  }
  return ids;
}

function hasExactMembers(
  actual: readonly string[],
  expected: readonly string[],
): boolean {
  return actual.length === expected.length
    && new Set(actual).size === expected.length
    && expected.every((entryId) => actual.includes(entryId));
}

function assertReviewedRegexImplementation(
  input: TavernPlanInput,
  group: LocalRegexImplementationGroupBindingV1,
): void {
  const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const definitions = new Map(input.binding.status === 'exact'
    ? input.binding.manifest.entries.map((entry) => [entry.entryId, entry] as const)
    : []);
  const sourceComponent = input.binding.status === 'exact'
    ? input.binding.manifest.components.find(
        ({ id }) => id === reviewed.componentIds.legacy,
      )
    : undefined;
  const targetComponent = input.binding.status === 'exact'
    ? input.binding.manifest.components.find(
        ({ id }) => id === reviewed.componentIds.workshop,
      )
    : undefined;
  const generatedDefinitions = input.binding.status === 'exact'
    ? input.binding.manifest.entries.filter(
        ({ provenance }) => provenance === 'build-generated',
      )
    : [];
  const sourceEntryIds = reviewed.members.map(({ sourceEntryId }) => sourceEntryId);
  const generatedEntryIds = reviewed.members.map(
    ({ generatedEntryId }) => generatedEntryId,
  );
  const owners = new Map<string, string[]>();
  if (input.binding.status === 'exact') {
    for (const component of input.binding.manifest.components) {
      for (const entryId of component.memberEntryIds) {
        const entryOwners = owners.get(entryId) ?? [];
        entryOwners.push(component.id);
        owners.set(entryId, entryOwners);
      }
    }
  }
  const valid = group.sourceComponentId === reviewed.componentIds.legacy
    && group.generatedComponentId === reviewed.componentIds.workshop
    && (
      group.observation.kind !== 'reviewed'
      || group.observation.componentId === reviewed.componentIds.legacy
      || group.observation.componentId === reviewed.componentIds.workshop
    )
    && group.members.length === reviewed.members.length
    && sourceComponent !== undefined
    && targetComponent !== undefined
    && hasExactMembers(sourceComponent.memberEntryIds, sourceEntryIds)
    && hasExactMembers(targetComponent.memberEntryIds, generatedEntryIds)
    && hasExactMembers(
      generatedDefinitions.map(({ entryId }) => entryId),
      generatedEntryIds,
    )
    && reviewed.members.every((relation, index) => {
      const source = definitions.get(relation.sourceEntryId);
      const generated = definitions.get(relation.generatedEntryId);
      const member = group.members[index];
      return source?.provenance === 'source-backed'
        && source.kind === 'regex'
        && source.tavernRegex !== undefined
        && generated?.provenance === 'build-generated'
        && generated.derivedFromEntryId === relation.sourceEntryId
        && member?.sourceEntryId === relation.sourceEntryId
        && member.generatedEntryId === relation.generatedEntryId
        && owners.get(relation.sourceEntryId)?.length === 1
        && owners.get(relation.sourceEntryId)?.[0]
          === reviewed.componentIds.legacy
        && owners.get(relation.generatedEntryId)?.length === 1
        && owners.get(relation.generatedEntryId)?.[0]
          === reviewed.componentIds.workshop;
    });
  if (!valid) {
    throw new TypeError('Workshop Tavern Regex implementation is not reviewed');
  }
}

function builtinRegexImplementationChanges(
  input: TavernPlanInput,
  installedRegexIds: ReadonlyMap<string, string>,
): readonly WorkshopTavernBuiltinRegexChangeV1[] {
  if (input.binding.status !== 'exact') {
    throw new TypeError('Workshop Tavern CardManifest binding is unavailable');
  }
  const tavern = input.snapshot.tavern;
  if (tavern === null) {
    if ((input.binding.regexImplementationGroups ?? []).length > 0) {
      throw new TypeError('Workshop Tavern Regex sources are unavailable');
    }
    return Object.freeze([]);
  }
  const definitions = new Map(input.binding.manifest.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const proposalComponents = new Map(input.proposal.components.map((component) => (
    [component.id, component] as const
  )));
  const packageRegexIds = new Set(installedRegexIds.values());
  const changes: WorkshopTavernBuiltinRegexChangeV1[] = [];
  const groups = input.binding.regexImplementationGroups ?? [];

  for (const group of groups) {
    const sourceProposal = proposalComponents.get(group.sourceComponentId);
    const generatedProposal = proposalComponents.get(group.generatedComponentId);
    const sourceImplementation = sourceProposal?.implementation ?? null;
    const generatedImplementation = generatedProposal?.implementation ?? null;
    if (
      sourceProposal === undefined
      || generatedProposal === undefined
      || sourceImplementation === null
      || generatedImplementation === null
      || sourceImplementation.sourceComponentId !== group.sourceComponentId
      || sourceImplementation.generatedComponentId !== group.generatedComponentId
      || generatedImplementation.sourceComponentId !== group.sourceComponentId
      || generatedImplementation.generatedComponentId !== group.generatedComponentId
      || sourceImplementation.targetComponentId
        !== generatedImplementation.targetComponentId
    ) {
      throw new TypeError('Workshop Tavern Regex implementation target is ambiguous');
    }
    const targetComponentId = sourceImplementation.targetComponentId;
    if (group.observation.kind === 'unavailable') {
      if (targetComponentId !== null) {
        throw new TypeError('Workshop Tavern Regex implementation is unavailable');
      }
      continue;
    }
    assertReviewedRegexImplementation(input, group);

    const currentComponentId = group.observation.kind === 'reviewed'
      ? group.observation.componentId
      : null;
    if (
      targetComponentId !== null
      && targetComponentId !== group.sourceComponentId
      && targetComponentId !== group.generatedComponentId
    ) {
      throw new TypeError('Workshop Tavern Regex implementation target is unreviewed');
    }
    if (targetComponentId === null && currentComponentId !== null) {
      throw new TypeError('Reviewed Workshop Tavern Regex target cannot be cleared');
    }
    const replacingImplementation = targetComponentId !== null
      && targetComponentId !== currentComponentId;
    const targetUsesSource = targetComponentId === group.sourceComponentId;
    const targetProposal = targetUsesSource ? sourceProposal : generatedProposal;
    const implementation = replacingImplementation
      ? {
          sourceComponentId: currentComponentId as
            NonNullable<WorkshopTavernBuiltinRegexChangeV1['implementation']>[
              'sourceComponentId'
            ],
          targetComponentId: targetComponentId as
            NonNullable<WorkshopTavernBuiltinRegexChangeV1['implementation']>[
              'targetComponentId'
            ],
        }
      : null;
    const members = group.members.map((member) => {
      const sourceDefinition = definitions.get(member.sourceEntryId);
      const targetEntryId = targetUsesSource
        ? member.sourceEntryId
        : member.generatedEntryId;
      const targetDefinition = targetComponentId === null
        ? null
        : definitions.get(targetEntryId);
      const projection = member.sourceIndex === null
        ? undefined
        : input.snapshot.projection.regexes[member.sourceIndex];
      const source = member.sourceIndex === null
        ? undefined
        : tavern.regexSources[member.sourceIndex];
      const sourceProposedEntry = sourceProposal.entries.find(
        ({ entryId }) => entryId === member.sourceEntryId,
      );
      const generatedProposedEntry = generatedProposal.entries.find(
        ({ entryId }) => entryId === member.generatedEntryId,
      );
      const targetProposedEntry = targetComponentId === null
        ? sourceProposedEntry
        : targetProposal.entries.find(({ entryId }) => entryId === targetEntryId);
      if (
        sourceDefinition?.provenance !== 'source-backed'
        || sourceDefinition.kind !== 'regex'
        || sourceDefinition.tavernRegex === undefined
        || !projection?.locator
        || !source
        || member.enabled === null
        || member.currentContent === null
        || typeof sourceProposedEntry?.enabled !== 'boolean'
        || typeof generatedProposedEntry?.enabled !== 'boolean'
        || typeof targetProposedEntry?.enabled !== 'boolean'
        || (
          targetComponentId === null
          && sourceProposedEntry.enabled !== generatedProposedEntry.enabled
        )
        || projection.locator.sourceId !== sourceDefinition.sourceBinding.sourceId
        || projection.locator.sourceName !== sourceDefinition.sourceBinding.sourceName
        || packageRegexIds.has(projection.locator.sourceId)
      ) {
        throw new TypeError('Workshop Tavern Regex replacement member is not exact');
      }
      if (!replacingImplementation) {
        if (targetProposedEntry.enabled === member.enabled) return null;
        return {
          sourceId: source.sourceId,
          sourceEntryId: member.sourceEntryId,
          targetEntryId: member.sourceEntryId,
          sourceIdentity: {
            id: projection.locator.sourceId,
            scriptName: projection.locator.sourceName,
          },
          initial: { enabled: member.enabled, content: member.currentContent },
          target: {
            enabled: targetProposedEntry.enabled,
            content: member.currentContent,
          },
          implementation: null,
        } satisfies WorkshopTavernBuiltinRegexChangeV1;
      }
      if (targetDefinition?.kind !== 'regex' || targetDefinition.tavernRegex === undefined) {
        throw new TypeError('Workshop Tavern Regex target definition is invalid');
      }
      const targetObservable = projectWorkshopTavernRegexObservableV1(
        targetDefinition.tavernRegex,
      );
      if (targetObservable.kind !== 'regex') {
        throw new TypeError('Workshop Tavern Regex target projection is invalid');
      }
      return {
        sourceId: source.sourceId,
        sourceEntryId: member.sourceEntryId,
        targetEntryId,
        sourceIdentity: {
          id: projection.locator.sourceId,
          scriptName: projection.locator.sourceName,
        },
        initial: {
          enabled: member.enabled,
          content: member.currentContent,
        },
        target: {
          enabled: targetProposedEntry.enabled,
          content: targetObservable.content,
        },
        implementation,
      } satisfies WorkshopTavernBuiltinRegexChangeV1;
    });
    changes.push(...members.filter(
      (member): member is WorkshopTavernBuiltinRegexChangeV1 => member !== null,
    ));
  }
  return Object.freeze(changes);
}

function createBuiltinCardChanges(
  input: TavernPlanInput,
  installedRegexIds: ReadonlyMap<string, string>,
): Readonly<{
  builtinRegexChanges: readonly WorkshopTavernBuiltinRegexChangeV1[];
  primarySwitches: readonly WorkshopTavernApplyPlanV1['primarySwitches'][number][];
}> {
  if (input.binding.status !== 'exact') {
    return planFailure('card-recognition-invalid');
  }
  const tavern = input.snapshot.tavern;
  const definitions = new Map(input.binding.manifest.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const bindings = new Map(input.binding.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const proposals = new Map(input.proposal.components.map((component) => (
    [component.id, component] as const
  )));
  const installedPhysicalRegexIds = new Set(installedRegexIds.values());
  const builtinRegexChanges: WorkshopTavernBuiltinRegexChangeV1[] = [];
  const primarySwitches: WorkshopTavernApplyPlanV1[
    'primarySwitches'
  ][number][] = [];
  const sourceIds = new Set<string>();

  for (const component of input.binding.manifest.components) {
    const proposed = proposals.get(component.id);
    if (!proposed) return planFailure('card-recognition-invalid');
    const targets = new Map(proposed.entries.map((entry) => (
      [entry.entryId, entry.enabled] as const
    )));
    for (const entryId of component.memberEntryIds) {
      const binding = bindings.get(entryId);
      if (binding?.implementation !== undefined) continue;
      const targetEnabled = targets.get(entryId);
      if (binding?.enabled === targetEnabled) continue;
      if (
        !binding
        || binding.status !== 'exact'
        || typeof binding.sourceIndex !== 'number'
        || typeof binding.enabled !== 'boolean'
        || typeof targetEnabled !== 'boolean'
      ) {
        return planFailure('card-recognition-invalid');
      }

      if (binding.kind === 'regex') {
        const definition = definitions.get(entryId);
        const projection = input.snapshot.projection.regexes[binding.sourceIndex];
        const source = tavern?.regexSources[binding.sourceIndex];
        const observable = projection?.contentIdentity.kind === 'tavern-observable'
          ? projection.contentIdentity.value
          : null;
        if (
          definition?.provenance !== 'source-backed'
          || definition.kind !== 'regex'
          || definition.sourceBinding.sourceType !== 'regex'
          || !projection?.locator
          || observable?.kind !== 'regex'
          || !source
          || projection.locator.sourceId !== definition.sourceBinding.sourceId
          || projection.locator.sourceName !== definition.sourceBinding.sourceName
          || installedPhysicalRegexIds.has(projection.locator.sourceId)
          || sourceIds.has(source.sourceId)
        ) {
          return planFailure('builtin-regex-change-invalid');
        }
        sourceIds.add(source.sourceId);
        builtinRegexChanges.push({
          sourceId: source.sourceId,
          sourceEntryId: entryId,
          targetEntryId: entryId,
          sourceIdentity: {
            id: projection.locator.sourceId,
            scriptName: projection.locator.sourceName,
          },
          initial: {
            enabled: binding.enabled,
            content: observable.content,
          },
          target: {
            enabled: targetEnabled,
            content: observable.content,
          },
          implementation: null,
        });
        continue;
      }

      const source = tavern?.worldbookSources[binding.sourceIndex];
      if (
        !source
        || source.source !== 'primary'
        || sourceIds.has(source.sourceId)
      ) {
        return planFailure('primary-switch-change-invalid');
      }
      sourceIds.add(source.sourceId);
      primarySwitches.push({ sourceId: source.sourceId, enabled: targetEnabled });
    }
  }

  const implementationChanges = withPlanFailureReason(
    'builtin-regex-change-invalid',
    () => builtinRegexImplementationChanges(input, installedRegexIds),
  );
  return Object.freeze({
    builtinRegexChanges: Object.freeze([
      ...builtinRegexChanges,
      ...implementationChanges,
    ]),
    primarySwitches: Object.freeze(primarySwitches),
  });
}

/**
 * Creates the declarative target from the exact V1 proposal and its
 * Index-authenticated ReleaseDocuments. It performs no network I/O and never
 * receives Tavern capabilities or local character identity.
 */
export function createWorkshopTavernApplyPlanDraft(
  input: TavernPlanInput,
): WorkshopTavernApplyPlanWorkerResponseV1 {
  if (input.binding.status !== 'exact') {
    return planFailure('card-recognition-invalid');
  }
  if (
    input.proposal.resolution.status !== 'resolved'
    && input.proposal.resolution.status !== 'unchecked'
  ) {
    return planFailure('proposal-plan-invalid');
  }
  if (input.closure.status !== 'complete') {
    return planFailure('package-plan-invalid');
  }
  const installedRegexIds = withPlanFailureReason(
    'card-recognition-invalid',
    () => currentRegexIds(input),
  );

  const indexPackages = new Map(input.index.packages.map((pkg) => [
    pkg.packageId,
    pkg,
  ]));
  const documents = new Map(input.closure.releases.map((release) => [
    releaseKey(release.packageId, release.version),
    release,
  ]));
  const packages: WorkshopTavernApplyPlanV1['packages'][number][] = [];
  const worldbookEntries: WorkshopTavernApplyPlanV1['worldbookEntries'][number][] = [];
  const regexes: WorkshopTavernApplyPlanV1['regexes'][number][] = [];
  const releaseDocuments:
    WorkshopTavernApplyPlanWorkerResponseV1['releaseDocuments'][number][] = [];

  withPlanFailureReason('package-plan-invalid', () => {
    for (const proposed of input.proposal.packages) {
    if (
      proposed.version === null
      || proposed.artifactSha256 === null
      || proposed.availability !== 'available'
      || proposed.entries.some(({ enabled }) => enabled === null)
    ) {
      throw new TypeError('Workshop Tavern package target is unresolved');
    }
    const registryPackage = indexPackages.get(proposed.id);
    if (!registryPackage || registryPackage.availability !== 'available') {
      throw new TypeError('Workshop Tavern package is absent from the Index');
    }
    const indexRelease = registryPackage.releases.find(
      ({ version }) => version === proposed.version,
    );
    const hydrated = documents.get(releaseKey(proposed.id, proposed.version));
    if (
      !indexRelease
      || indexRelease.availability !== 'available'
      || indexRelease.artifact.sha256 !== proposed.artifactSha256
      || !hydrated
    ) {
      throw new TypeError('Workshop Tavern release identity is incomplete');
    }
    const hydratedDocument = workshopReleaseDocumentPersistedSchema.parse(
      hydrated.document,
    );
    const release = {
      packageId: proposed.id,
      version: proposed.version,
      artifact: indexRelease.artifact,
      releaseDocumentSha256: indexRelease.releaseDocument.sha256,
    };
    const enabledByEntryId = new Map(proposed.entries.map((entry) => [
      entry.entryId,
      entry.enabled,
    ]));
    const orderedEntryIds = [
      ...hydratedDocument.ordering.worldbookOrder,
      ...hydratedDocument.ordering.regexOrder,
    ];
    const packageEntries: WorkshopTavernApplyPlanV1[
      'packages'
    ][number]['entries'][number][] = [];
    for (const entryId of orderedEntryIds) {
      const definition = hydratedDocument.entries[entryId];
      const enabled = enabledByEntryId.get(entryId);
      if (!definition || typeof enabled !== 'boolean') {
        throw new TypeError('Workshop Tavern entry target is incomplete');
      }
      const identityBase = {
        packageId: proposed.id,
        version: proposed.version,
        artifactSha256: proposed.artifactSha256,
        entryId,
      } as const;
      const marker = formatWorkshopManagedEntryMarkerV1({
        title: indexRelease.displayName,
        packageType: registryPackage.type,
        packageId: proposed.id,
        version: proposed.version,
        artifactSha256Prefix: proposed.artifactSha256.slice(0, 16),
        entryId,
      });
      if (definition.type === 'regex') {
        const regexId = installedRegexIds.get(`${proposed.id}\u0000${entryId}`)
          ?? definition.content.id;
        packageEntries.push({ entryId, kind: 'regex', enabled, regexId });
        regexes.push({
          identity: { ...identityBase, kind: 'regex' },
          regex: projectWorkshopDymodRegexToTavernV1(
            definition.content,
            marker,
            regexId,
            enabled,
          ),
        });
      } else {
        packageEntries.push({
          entryId,
          kind: definition.type,
          enabled,
          displayName: definition.content.displayName,
          images: [...definition.content.images],
        });
        worldbookEntries.push({
          identity: { ...identityBase, kind: definition.type },
          entry: projectWorkshopDymodWorldbookToTavernV1(
            definition.content.worldbook,
            marker,
            enabled,
          ),
        });
      }
    }
    if (
      packageEntries.length !== proposed.entries.length
      || new Set(packageEntries.map(({ entryId }) => entryId)).size
        !== packageEntries.length
    ) {
      throw new TypeError('Workshop Tavern package inventory is not exact');
    }
    packages.push({
      release,
      entries: packageEntries,
    });
    if (!installationReleaseIsUnchanged(
      input,
      release,
      packageEntries,
    )) {
      releaseDocuments.push({
        release,
        bytes: hydrated.canonicalBytes,
      });
    }
    }
  });

  const cardChanges = createBuiltinCardChanges(input, installedRegexIds);
  const plan = withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernApplyPlanSchemaV1.parse({
    snapshotId: input.snapshotId,
    registry: {
      trustDomain: input.descriptor.trustDomain,
      generation: input.descriptor.generation,
      indexSha256: input.descriptor.indexSha256,
    },
    packages,
    worldbookEntries,
    regexes,
    builtinRegexChanges: cardChanges.builtinRegexChanges,
    primarySwitches: cardChanges.primarySwitches,
    })
  ));

  return withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernApplyPlanWorkerResponseSchemaV1.parse({
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'apply-plan',
    requestId: input.requestId,
    sessionRevision: input.sessionRevision,
    plan,
    releaseDocuments,
    })
  ));
}
