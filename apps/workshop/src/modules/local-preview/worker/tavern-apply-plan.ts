import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernApplyPlanSchemaV1,
  type WorkshopTavernBuiltinRegexReplacementV1,
  type WorkshopTavernApplyPlanV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  workshopReleaseDocumentSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

import type {
  HydratedReleaseDocumentClosureV1,
  InstalledPackageRecognitionV1,
  LocalCardManifestBindingV1,
  LocalPreviewProposalStateV1,
  LocalRegexImplementationGroupBindingV1,
  LocalSnapshotV1,
} from '@/modules/local-preview/domain';
import type {
  RegistryIndex,
  RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';

import {
  workshopTavernApplyPlanWorkerResponseSchemaV1,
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

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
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
    if (entry.kind !== 'character') return true;
    const installedEntries = installed.entries.filter(
      ({ entryId }) => entryId === entry.entryId,
    );
    return installedEntries.length === 1
      && installedEntries[0]?.kind === 'character'
      && installedEntries[0].displayName === entry.displayName;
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
      group.selectedComponentId === null
      || group.selectedComponentId === reviewed.componentIds.legacy
      || group.selectedComponentId === reviewed.componentIds.workshop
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

function builtinRegexReplacements(
  input: TavernPlanInput,
  installedRegexIds: ReadonlyMap<string, string>,
): readonly WorkshopTavernBuiltinRegexReplacementV1[] {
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
  const replacements: WorkshopTavernBuiltinRegexReplacementV1[] = [];
  const groups = input.binding.regexImplementationGroups ?? [];
  const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const hasImplementationSurface = input.binding.manifest.entries.some(
    ({ provenance }) => provenance === 'build-generated',
  ) || input.binding.manifest.components.some(({ id }) => (
    id === reviewed.componentIds.legacy || id === reviewed.componentIds.workshop
  ));
  if (
    (hasImplementationSurface && groups.length !== 1)
    || (!hasImplementationSurface && groups.length !== 0)
  ) {
    throw new TypeError('Workshop Tavern Regex implementation group is incomplete');
  }

  for (const group of groups) {
    assertReviewedRegexImplementation(input, group);
    const sourceProposal = proposalComponents.get(group.sourceComponentId);
    const generatedProposal = proposalComponents.get(group.generatedComponentId);
    const selectedTargets = [sourceProposal, generatedProposal].filter((component) => (
      component?.implementation?.selection === 'selected'
    ));
    if (selectedTargets.length !== 1) {
      throw new TypeError('Workshop Tavern Regex implementation target is ambiguous');
    }
    const targetComponent = selectedTargets[0]!;
    if (group.selectedComponentId === targetComponent.id) continue;
    if (!group.applicable || group.members.length !== 8) {
      throw new TypeError('Workshop Tavern Regex implementation is not replaceable');
    }

    const targetUsesSource = targetComponent.id === group.sourceComponentId;
    const members = group.members.map((member) => {
      const sourceDefinition = definitions.get(member.sourceEntryId);
      const targetDefinition = definitions.get(
        targetUsesSource ? member.sourceEntryId : member.generatedEntryId,
      );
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
        || member.currentContent === null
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
      return {
        sourceId: source.sourceId,
        sourceEntryId: member.sourceEntryId,
        targetEntryId: targetUsesSource
          ? member.sourceEntryId
          : member.generatedEntryId,
        sourceIdentity: {
          id: projection.locator.sourceId,
          scriptName: projection.locator.sourceName,
        },
        initialContent: member.currentContent,
        targetContent: targetObservable.content,
      };
    });
    replacements.push({
      sourceComponentId: group.selectedComponentId as
        WorkshopTavernBuiltinRegexReplacementV1['sourceComponentId'],
      targetComponentId: targetComponent.id as
        WorkshopTavernBuiltinRegexReplacementV1['targetComponentId'],
      members,
    });
  }
  return Object.freeze(replacements);
}

/**
 * Creates the declarative target from the exact V1 proposal and its
 * Index-authenticated ReleaseDocuments. It performs no network I/O and never
 * receives Tavern capabilities or local character identity.
 */
export function createWorkshopTavernApplyPlanDraft(
  input: TavernPlanInput,
): WorkshopTavernApplyPlanWorkerResponseV1 {
  if (
    input.binding.status !== 'exact'
    || input.closure.status !== 'complete'
    || input.proposal.resolution.status !== 'resolved'
  ) {
    throw new TypeError('Workshop Tavern apply input is not complete');
  }
  const installedRegexIds = currentRegexIds(input);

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
    const hydratedDocument = workshopReleaseDocumentSchemaV1.parse(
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
        packageEntries.push(definition.type === 'character'
          ? {
              entryId,
              kind: definition.type,
              enabled,
              displayName: definition.content.displayName,
            }
          : { entryId, kind: definition.type, enabled });
        const source = definition.type === 'character'
          ? definition.content.worldbook
          : definition.content;
        worldbookEntries.push({
          identity: { ...identityBase, kind: definition.type },
          entry: projectWorkshopDymodWorldbookToTavernV1(
            source,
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
    packages.push({ release, entries: packageEntries });
    if (!installationReleaseIsUnchanged(input, release, packageEntries)) {
      releaseDocuments.push({
        release,
        bytes: hydrated.canonicalBytes,
      });
    }
  }

  const proposalComponents = new Map(input.proposal.components.map(
    (component) => [component.id, component],
  ));
  const primarySwitches: WorkshopTavernApplyPlanV1['primarySwitches'][number][]
    = [];
  const sourceIds = new Set<string>();
  for (const component of input.binding.manifest.components) {
    const proposed = proposalComponents.get(component.id);
    if (!proposed) throw new TypeError('Workshop Tavern component is missing');
    const enabledByEntryId = new Map(proposed.entries.map((entry) => [
      entry.entryId,
      entry.enabled,
    ]));
    for (const entryId of component.memberEntryIds) {
      const binding = input.binding.entries.find(
        (candidate) => candidate.entryId === entryId,
      );
      const enabled = enabledByEntryId.get(entryId);
      if (binding?.implementation !== undefined) continue;
      if (
        !binding
        || binding.kind === 'regex'
        || binding.status !== 'exact'
        || typeof binding.sourceIndex !== 'number'
        || typeof binding.enabled !== 'boolean'
        || typeof enabled !== 'boolean'
      ) {
        throw new TypeError('Workshop Tavern primary switch is not exact');
      }
      if (binding.enabled !== enabled) {
        const source = input.snapshot.tavern?.worldbookSources[
          binding.sourceIndex
        ];
        if (
          !source
          || source.source !== 'primary'
          || sourceIds.has(source.sourceId)
        ) {
          throw new TypeError('Workshop Tavern primary switch is not exact');
        }
        sourceIds.add(source.sourceId);
        primarySwitches.push({
          sourceId: source.sourceId,
          enabled,
        });
      }
    }
  }

  const plan = workshopTavernApplyPlanSchemaV1.parse({
    snapshotId: input.snapshotId,
    registry: {
      trustDomain: input.descriptor.trustDomain,
      generation: input.descriptor.generation,
      indexSha256: input.descriptor.indexSha256,
    },
    packages,
    worldbookEntries,
    regexes,
    builtinRegexReplacements: builtinRegexReplacements(input, installedRegexIds),
    primarySwitches,
  });

  return workshopTavernApplyPlanWorkerResponseSchemaV1.parse({
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'apply-plan',
    requestId: input.requestId,
    sessionRevision: input.sessionRevision,
    plan,
    releaseDocuments,
  });
}
