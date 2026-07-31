import {
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernApplyPlanSchemaV1,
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
): boolean {
  const installed = input.snapshot.tavern?.installation?.packages.find(
    (candidate) => (
      candidate.packageId === release.packageId
      && candidate.version === release.version
    ),
  );
  return installed !== undefined
    && installed.artifactSha256 === release.artifact.sha256
    && installed.releaseDocumentSha256 === release.releaseDocumentSha256;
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
        packageEntries.push({ entryId, kind: definition.type, enabled });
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
    if (!installationReleaseIsUnchanged(input, release)) {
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
