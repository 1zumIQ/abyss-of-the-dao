import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernApplyPlanSchemaV2,
  type WorkshopTavernBuiltinRegexChangeV1,
  type WorkshopTavernResolvedTargetApplyPlanV2,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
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
import {
  projectLocalPreviewPackageBodyIntentV1,
  type LocalPreviewPackageContentStateV1,
} from '@/modules/local-preview/domain/package-release-content';
import type {
  LocalSnapshotV1,
} from '@/modules/local-preview/domain/local-snapshot';
import type {
  RegistryIndex,
  RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';

import {
  workshopTavernPackageRemovalApplyPlanWorkerResponseSchemaV1,
  workshopTavernResolvedTargetApplyPlanWorkerResponseSchemaV1,
  type WorkshopTavernApplyPlanFailureReasonV1,
  type WorkshopTavernPackageRemovalApplyPlanWorkerResponseV1,
  type WorkshopTavernResolvedTargetApplyPlanWorkerResponseV1,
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
  actualClosure: HydratedReleaseDocumentClosureV1;
  closure: HydratedReleaseDocumentClosureV1;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
}>;

type TavernPackageRemovalPlanInput = Readonly<{
  requestId: string;
  snapshotId: string;
  sessionRevision: number;
  descriptor: RegistrySnapshotDescriptorWireV1;
  snapshot: LocalSnapshotV1;
  removePackageIds: readonly string[];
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

function exactInstalledRelease(
  input: TavernPlanInput,
  release: WorkshopTavernResolvedTargetApplyPlanV2['packages'][number]['release'],
): NonNullable<
  NonNullable<LocalSnapshotV1['tavern']>['installation']
>['packages'][number] | null {
  const candidates = input.snapshot.tavern?.installation?.packages.filter(
    ({ packageId }) => packageId === release.packageId,
  ) ?? [];
  if (candidates.length > 1) {
    throw new TypeError('Workshop Tavern installed package identity is ambiguous');
  }
  const installed = candidates[0];
  return installed !== undefined
    && installed.version === release.version
    && installed.artifactSha256 === release.artifact.sha256
    && installed.releaseDocumentSha256 === release.releaseDocumentSha256
    ? installed
    : null;
}

function installedReleaseInventoryIsExact(
  installed: NonNullable<ReturnType<typeof exactInstalledRelease>>,
  document: ReturnType<typeof workshopReleaseDocumentPersistedSchema.parse>,
  currentRegexIds: ReadonlyMap<string, string>,
): boolean {
  const orderedEntryIds = [
    ...document.ordering.worldbookOrder,
    ...document.ordering.regexOrder,
  ];
  return installed.entries.length === orderedEntryIds.length
    && installed.entries.every((entry, index) => {
      const entryId = orderedEntryIds[index];
      const definition = entryId === undefined
        ? undefined
        : document.entries[entryId];
      if (
        definition === undefined
        || entry.entryId !== entryId
        || entry.kind !== definition.type
      ) {
        return false;
      }
      if (definition.type !== 'regex') return true;
      return entry.kind === 'regex'
        && entry.regexId === currentRegexIds.get(
          `${installed.packageId}\u0000${entryId}`,
        );
    });
}

function installedReleaseMetadataIsReusable(
  installed: NonNullable<ReturnType<typeof exactInstalledRelease>>,
  document: ReturnType<typeof workshopReleaseDocumentPersistedSchema.parse>,
): boolean {
  return installed.entries.every((entry) => {
    const definition = document.entries[entry.entryId];
    if (definition === undefined || entry.kind !== definition.type) return false;
    if (definition.type === 'regex') {
      return true;
    }
    return entry.kind !== 'regex'
      && entry.displayName === definition.content.displayName
      && sameJson(entry.images, definition.content.images);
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
      group.observation.kind === 'unavailable'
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
    const selectedTargets = [sourceProposal, generatedProposal].filter((component) => (
      component !== undefined
      && component.implementation !== null
      && component.implementation !== undefined
      && component.implementation.observation.kind !== 'unavailable'
    ));
    if (selectedTargets.length !== 1) {
      throw new TypeError('Workshop Tavern Regex implementation target is ambiguous');
    }
    const targetComponent = selectedTargets[0]!;
    const currentCarrierId = group.observation.kind === 'unavailable'
      ? null
      : group.observation.componentId;
    const replacingImplementation = currentCarrierId !== targetComponent.id;
    assertReviewedRegexImplementation(input, group);
    if (group.observation.kind === 'unavailable' || group.members.length !== 8) {
      throw new TypeError('Workshop Tavern Regex implementation is not replaceable');
    }

    const targetUsesSource = targetComponent.id === group.sourceComponentId;
    const currentUsesSource = currentCarrierId === group.sourceComponentId;
    const targetEntries = new Map(targetComponent.entries.map((entry) => (
      [entry.entryId, entry] as const
    )));
    const implementation: WorkshopTavernBuiltinRegexChangeV1['implementation'] =
      replacingImplementation
        ? {
            sourceComponentId: group.observation.componentId as NonNullable<
              WorkshopTavernBuiltinRegexChangeV1['implementation']
            >['sourceComponentId'],
            targetComponentId: targetComponent.id as NonNullable<
              WorkshopTavernBuiltinRegexChangeV1['implementation']
            >['targetComponentId'],
          }
        : null;
    const members = group.members.flatMap((member) => {
      const sourceDefinition = definitions.get(member.sourceEntryId);
      const currentEntryId = currentUsesSource
        ? member.sourceEntryId
        : member.generatedEntryId;
      const targetEntryId = targetUsesSource
        ? member.sourceEntryId
        : member.generatedEntryId;
      const targetDefinition = definitions.get(
        targetEntryId,
      );
      const targetEntry = targetEntries.get(targetEntryId);
      const projection = member.sourceIndex === null
        ? undefined
        : input.snapshot.projection.regexes[member.sourceIndex];
      const source = member.sourceIndex === null
        ? undefined
        : tavern.regexSources[member.sourceIndex];
      if (
        sourceDefinition?.provenance !== 'source-backed'
        || sourceDefinition.kind !== 'regex'
        || sourceDefinition.tavernRegex === undefined
        || targetDefinition?.kind !== 'regex'
        || targetDefinition.tavernRegex === undefined
        || !projection?.locator
        || !source
        || member.enabled === null
        || member.currentContent === null
        || typeof targetEntry?.enabled !== 'boolean'
        || projection.locator.sourceId !== sourceDefinition.sourceBinding.sourceId
        || projection.locator.sourceName !== sourceDefinition.sourceBinding.sourceName
        || packageRegexIds.has(projection.locator.sourceId)
      ) {
        throw new TypeError('Workshop Tavern Regex replacement member is not exact');
      }
      const targetObservable = projectWorkshopTavernRegexObservableV1(
        targetDefinition.tavernRegex,
      );
      if (targetObservable.kind !== 'regex') {
        throw new TypeError('Workshop Tavern Regex target projection is invalid');
      }
      if (!replacingImplementation && member.enabled === targetEntry.enabled) {
        return [];
      }
      return [{
        sourceId: source.sourceId,
        sourceEntryId: replacingImplementation ? member.sourceEntryId : currentEntryId,
        targetEntryId: replacingImplementation ? targetEntryId : currentEntryId,
        sourceIdentity: {
          id: projection.locator.sourceId,
          scriptName: projection.locator.sourceName,
        },
        initial: {
          enabled: member.enabled,
          content: member.currentContent,
        },
        target: {
          enabled: targetEntry.enabled,
          content: replacingImplementation
            ? targetObservable.content
            : member.currentContent,
        },
        implementation,
      }];
    });
    changes.push(...members);
  }
  return Object.freeze(changes);
}

function createBuiltinCardChanges(
  input: TavernPlanInput,
  installedRegexIds: ReadonlyMap<string, string>,
): Readonly<{
  builtinRegexChanges: readonly WorkshopTavernBuiltinRegexChangeV1[];
  primarySwitches: readonly WorkshopTavernResolvedTargetApplyPlanV2[
    'primarySwitches'
  ][number][];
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
  const primarySwitches: WorkshopTavernResolvedTargetApplyPlanV2[
    'primarySwitches'
  ][number][] = [];
  const sourceIds = new Set<string>();
  const availableComponents = new Map(
    (input.proposal.actual?.availableComponents ?? []).map((component) => (
      [component.id, component] as const
    )),
  );
  const implementationIds = new Set(
    (input.binding.regexImplementationGroups ?? []).flatMap((group) => [
      group.sourceComponentId,
      group.generatedComponentId,
    ]),
  );

  // Logical absence is physically materialized as all-off on every safe
  // ordinary binding, including members re-enabled by a card upgrade or host
  // drift after the sidecar was written.
  for (const component of input.binding.manifest.components) {
    if (implementationIds.has(component.id)) continue;
    const proposed = proposals.get(component.id);
    const available = availableComponents.get(component.id);
    if (proposed === undefined && available?.addressable === false) continue;
    if (
      available === undefined
      || !available.addressable
      || proposed?.implementation != null
    ) {
      return planFailure('card-recognition-invalid');
    }
    const targets = new Map(component.memberEntryIds.map((entryId) => (
      [
        entryId,
        proposed === undefined
          ? false
          : proposed.entries.find((entry) => entry.entryId === entryId)?.enabled,
      ] as const
    )));
    if (
      proposed !== undefined
      && (
        proposed.entries.length !== component.memberEntryIds.length
        || proposed.entries.some(({ entryId }) => (
          !component.memberEntryIds.includes(entryId)
        ))
      )
    ) {
      return planFailure('card-recognition-invalid');
    }
    for (const entryId of component.memberEntryIds) {
      const binding = bindings.get(entryId);
      if (binding?.implementation !== undefined) continue;
      const targetEnabled = targets.get(entryId);
      if (binding?.enabled === targetEnabled) continue;
      if (
        !binding
        || (binding.status !== 'exact' && binding.status !== 'modified')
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
 * Creates the declarative target from the exact proposal and its
 * Index-authenticated ReleaseDocuments. It performs no network I/O and never
 * receives Tavern capabilities or local character identity.
 */
export function createWorkshopTavernApplyPlanDraft(
  input: TavernPlanInput,
): WorkshopTavernResolvedTargetApplyPlanWorkerResponseV1 {
  if (input.binding.status !== 'exact') {
    return planFailure('card-recognition-invalid');
  }
  if (
    input.proposal.resolution.status !== 'resolved'
    && input.proposal.resolution.status !== 'unchecked'
  ) {
    return planFailure('proposal-plan-invalid');
  }
  if (
    input.actualClosure.status !== 'complete'
    || input.closure.status !== 'complete'
    || !sameJson(
      input.actualClosure.registryIndexIdentity,
      input.closure.registryIndexIdentity,
    )
  ) {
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
  const actualDocuments = new Map(input.actualClosure.releases.map((release) => [
    releaseKey(release.packageId, release.version),
    release,
  ]));
  const packages: WorkshopTavernResolvedTargetApplyPlanV2[
    'packages'
  ][number][] = [];
  const unmanagedRegexRemovals: WorkshopTavernResolvedTargetApplyPlanV2[
    'unmanagedRegexRemovals'
  ][number][] = [];
  const releaseDocuments:
    WorkshopTavernResolvedTargetApplyPlanWorkerResponseV1[
      'releaseDocuments'
    ][number][] = [];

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
      const hydrated = documents.get(
        releaseKey(proposed.id, proposed.version),
      );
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
      const installed = exactInstalledRelease(input, release);
      const packageContent = input.packageContent.get(
        releaseKey(proposed.id, proposed.version),
      );
      let bodyIntent: ReturnType<
        typeof projectLocalPreviewPackageBodyIntentV1
      > | null = null;
      if (installed !== null) {
        if (packageContent === undefined) {
          throw new TypeError(
            'Workshop Tavern current package body state is unavailable',
          );
        }
        bodyIntent = projectLocalPreviewPackageBodyIntentV1(packageContent);
      }
      const bodyIntentByEntryId = new Map(bodyIntent?.entries.map((entry) => (
        [entry.entryId, entry] as const
      )) ?? []);
      if (
        bodyIntent !== null
        && (
          bodyIntent.packageId !== proposed.id
          || bodyIntent.version !== proposed.version
          || bodyIntent.entries.length !== orderedEntryIds.length
          || new Set(bodyIntent.entries.map(({ entryId }) => entryId)).size
            !== bodyIntent.entries.length
        )
      ) {
        throw new TypeError('Workshop Tavern package body intent is not exact');
      }
      const packageEntries: WorkshopTavernResolvedTargetApplyPlanV2[
        'packages'
      ][number]['entries'][number][] = [];
      for (const entryId of orderedEntryIds) {
        const definition = hydratedDocument.entries[entryId];
        const enabled = enabledByEntryId.get(entryId);
        const currentBodyIntent = bodyIntentByEntryId.get(entryId);
        if (
          !definition
          || typeof enabled !== 'boolean'
          || (
            bodyIntent !== null
            && currentBodyIntent?.kind !== definition.type
          )
        ) {
          throw new TypeError('Workshop Tavern entry target is incomplete');
        }
        packageEntries.push({
          entryId,
          kind: definition.type,
          enabled,
          body: currentBodyIntent?.body ?? { mode: 'restore-signed' },
        });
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
      const installedInventoryIsExact = installed !== null
        && installedReleaseInventoryIsExact(
          installed,
          hydratedDocument,
          installedRegexIds,
        );
      if (
        packageEntries.some(({ body }) => body.mode === 'preserve-current')
        && !installedInventoryIsExact
      ) {
        throw new TypeError(
          'Workshop Tavern preserve intent does not match installed inventory',
        );
      }
      if (
        packageEntries.some(({ body }) => body.mode === 'restore-signed')
        || installed === null
        || !installedInventoryIsExact
        || !installedReleaseMetadataIsReusable(
          installed,
          hydratedDocument,
        )
      ) {
        releaseDocuments.push({
          release,
          bytes: hydrated.canonicalBytes.slice(),
        });
      }
    }

    const proposedPackageIds = new Set(
      input.proposal.packages.map(({ id }) => id),
    );
    const ledgerPackageIds = new Set(
      input.snapshot.tavern?.installation?.packages.map(({ packageId }) => (
        packageId
      )) ?? [],
    );
    for (const recognized of input.recognition.releases) {
      if (
        recognized.status !== 'available'
        || recognized.diagnostics.length !== 0
        || proposedPackageIds.has(recognized.packageId)
        || ledgerPackageIds.has(recognized.packageId)
      ) {
        continue;
      }
      const registryPackage = indexPackages.get(recognized.packageId);
      const indexRelease = registryPackage?.availability === 'available'
        ? registryPackage.releases.find(
            ({ version }) => version === recognized.version,
          )
        : undefined;
      const hydrated = actualDocuments.get(releaseKey(
        recognized.packageId,
        recognized.version,
      ));
      if (
        !indexRelease
        || indexRelease.availability !== 'available'
        || indexRelease.artifact.sha256 !== recognized.artifactSha256
        || !hydrated
      ) {
        throw new TypeError('Unmanaged Regex removal release is unavailable');
      }
      const document = workshopReleaseDocumentPersistedSchema.parse(
        hydrated.document,
      );
      const orderedEntryIds = [
        ...document.ordering.worldbookOrder,
        ...document.ordering.regexOrder,
      ];
      const recognizedEntries = new Map(recognized.entries.map((entry) => (
        [entry.entryId, entry] as const
      )));
      if (
        orderedEntryIds.length !== recognized.entries.length
        || document.ordering.worldbookOrder.length !== 0
        || orderedEntryIds.some((entryId) => {
          const definition = document.entries[entryId];
          const claim = recognizedEntries.get(entryId);
          return definition?.type !== 'regex'
            || claim?.sources.length !== 1
            || claim.sources[0]?.kind !== 'regex';
        })
      ) {
        throw new TypeError('Unmanaged Regex removal inventory is not exact');
      }
      const release = {
        packageId: recognized.packageId,
        version: recognized.version,
        artifact: indexRelease.artifact,
        releaseDocumentSha256: indexRelease.releaseDocument.sha256,
      };
      unmanagedRegexRemovals.push({
        release,
        entries: orderedEntryIds.map((entryId) => ({
          entryId,
          kind: 'regex' as const,
        })),
      });
      releaseDocuments.push({
        release,
        bytes: hydrated.canonicalBytes.slice(),
      });
    }
  });

  const cardChanges = createBuiltinCardChanges(input, installedRegexIds);
  const plan = withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernApplyPlanSchemaV2.parse({
      kind: 'resolved-target',
      snapshotId: input.snapshotId,
      registry: {
        trustDomain: input.descriptor.trustDomain,
        generation: input.descriptor.generation,
        indexSha256: input.descriptor.indexSha256,
      },
      componentSelection: {
        coreVersion: input.binding.coreVersion,
        cardManifestHash: input.binding.cardManifestHash,
        selectedComponentIds: input.proposal.components
          .filter(({ implementation, required }) => (
            implementation == null && !required
          ))
          .map(({ id }) => id)
          .sort(),
      },
      packages,
      unmanagedRegexRemovals,
      builtinRegexChanges: cardChanges.builtinRegexChanges,
      primarySwitches: cardChanges.primarySwitches,
    })
  ));

  return withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernResolvedTargetApplyPlanWorkerResponseSchemaV1.parse({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'apply-plan',
      requestId: input.requestId,
      sessionRevision: input.sessionRevision,
      plan,
      releaseDocuments,
    })
  ));
}

/**
 * Creates a strict ledger-bound uninstall target for a Tavern snapshot whose
 * card is no longer recognizable. No release material is needed because the
 * Controller can reconcile the captured installation to the retained ledger.
 */
export function createWorkshopTavernPackageRemovalPlanDraft(
  input: TavernPackageRemovalPlanInput,
): WorkshopTavernPackageRemovalApplyPlanWorkerResponseV1 {
  const installation = input.snapshot.format === 'workshop-tavern-snapshot'
    && input.snapshot.tavern?.snapshotId === input.snapshotId
    ? input.snapshot.tavern.installation
    : null;
  if (installation === null) {
    return planFailure('package-plan-invalid');
  }
  const installedPackageIds = new Set<string>();
  for (const { packageId } of installation.packages) {
    if (installedPackageIds.has(packageId)) {
      return planFailure('package-plan-invalid');
    }
    installedPackageIds.add(packageId);
  }
  if (
    input.removePackageIds.length === 0
    || input.removePackageIds.some((packageId) => (
      !installedPackageIds.has(packageId)
    ))
  ) {
    return planFailure('package-plan-invalid');
  }

  const plan = withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernApplyPlanSchemaV2.parse({
      kind: 'package-removal',
      snapshotId: input.snapshotId,
      registry: {
        trustDomain: input.descriptor.trustDomain,
        generation: input.descriptor.generation,
        indexSha256: input.descriptor.indexSha256,
      },
      removePackageIds: [...input.removePackageIds],
    })
  ));

  return withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernPackageRemovalApplyPlanWorkerResponseSchemaV1.parse({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'apply-plan',
      requestId: input.requestId,
      sessionRevision: input.sessionRevision,
      plan,
      releaseDocuments: [],
    })
  ));
}
