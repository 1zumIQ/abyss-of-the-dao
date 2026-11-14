import {
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernApplyPlanSchemaV2,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernCardRegexStateV1,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernPlanSourcePackageV2,
  type WorkshopTavernPlanTargetPackageV2,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  lowestWorkshopEntryContentVersion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopInstallableEntry,
  workshopReleaseInventoryEntryIds,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  matchesWorkshopTavernRegistryReleaseV1,
  preservesWorkshopTavernLedgerRegexV1,
  resolveWorkshopTavernMarkerSourceEntryV1,
} from '@daoyuan/rules/tavern-apply';

import type {
  HydratedReleaseDocumentClosureV1,
  HydratedReleaseDocumentV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { ledgerRegexEntry, previewerEntryKind, previewerEntrySource } from '../domain/kinds';
import {
  installedEntrySourceKindV1,
  isWorkshopTavernLedgerPackageInventoryExactV1,
  isWorkshopTavernRecognizedInventoryCoveredByLedgerV1,
  type InstalledPackageRecognitionV1,
  type InstalledPackageReleaseRecognitionV1,
} from '@daoyuan/previewer/domain/installed-package-recognition';
import type {
  LocalCardManifestBindingV1,
  LocalRegexImplementationGroupBindingV1,
} from '@daoyuan/previewer/domain/card-manifest-binding';
import type {
  LocalPreviewProposalStateV1,
  LocalPreviewProposedPackageV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  createLocalPreviewPackageContentStateV1,
  localPreviewPackageContentKeyV1,
  localPreviewTavernObservationsV1,
  localPreviewUnrecordedLedgerRegexEntryIdsV1,
  projectLocalPreviewPackageBodyIntentV1,
  resolveLocalPreviewUnrecordedLedgerRegexesV1,
  type LocalPreviewPackageContentStateV1,
  type LocalPreviewTavernObservationsV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type {
  LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import {
  assertRegistryPreviewClosureBudgetUsageV1,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import type { RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';

import type {
  LocalPreviewTavernApplyRejectionV1,
  WorkshopTavernApplyPlanFailureEvidenceV1,
  WorkshopTavernApplyPlanFailureReasonV1,
  WorkshopTavernApplyPlanFailureSubjectV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import {
  workshopTavernEntryInventoryEvidence,
  workshopTavernRegexIdentityEvidence,
  workshopTavernUnavailableInputEvidence,
} from './tavern-apply-evidence';

import {
  workshopTavernApplyPlanWorkerResponseSchemaV1,
  type WorkshopTavernApplyPlanWorkerResponseV1,
} from './tavern-apply-protocol';

type TavernPlanBaseInput = Readonly<{
  snapshotId: string;
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: RegistryIndex;
  snapshot: LocalSnapshotV1;
  recognition: InstalledPackageRecognitionV1;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
}>;

export type WorkshopTavernApplySourceInputV1 = Pick<
  TavernPlanBaseInput,
  'index' | 'snapshot' | 'recognition' | 'evidenceClosure'
>;

type TavernProposalPlanInput = TavernPlanBaseInput & Readonly<{
  mode: 'proposal';
  binding: LocalCardManifestBindingV1;
  proposal: LocalPreviewProposalStateV1;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
}>;

type TavernRemovalPlanInput = TavernPlanBaseInput & Readonly<{
  mode: 'remove-packages';
  removePackageIds: readonly string[];
}>;

type TavernPlanInput = TavernProposalPlanInput | TavernRemovalPlanInput;

type TavernLogicalApplyPlan = Readonly<{
  plan: WorkshopTavernApplyPlanWorkerResponseV1['plan'];
  releaseDocuments: readonly Readonly<{
    release: WorkshopTavernReleaseIdentityV1;
    hydrated: HydratedReleaseDocumentV1;
  }>[];
}>;

type TavernInstalledPackage = NonNullable<
  NonNullable<LocalSnapshotV1['tavern']>['installation']
>['packages'][number];

type SignedSourceReleaseEvidence = Readonly<{
  release: WorkshopTavernPlanReleaseV1;
  hydrated: HydratedReleaseDocumentV1;
}>;

type CardRegexImplementation = Readonly<{
  sourceComponentId: NonNullable<WorkshopTavernCardRegexStateV1['componentId']>;
  targetComponentId: NonNullable<WorkshopTavernCardRegexStateV1['componentId']>;
}>;

type CardRegexChange = Readonly<{
  sourceId: string;
  sourceEntryId: string;
  targetEntryId: string;
  sourceIdentity: WorkshopTavernCardRegexStateV1['sourceIdentity'];
  initial: Readonly<{
    enabled: boolean;
    content: WorkshopTavernCardRegexStateV1['content'];
  }>;
  target: Readonly<{
    enabled: boolean;
    content: WorkshopTavernCardRegexStateV1['content'];
  }>;
  implementation: CardRegexImplementation | null;
}>;

type PrimaryWorldbookChange = Readonly<{
  sourceId: string;
  initialEnabled: boolean;
  targetEnabled: boolean;
}>;

/**
 * An Error's own fields do not cross the Worker boundary, so the Worker reply
 * carries `subject` and `evidence` as explicit fields.
 */
export class WorkshopTavernApplyPlanFailure extends Error {
  readonly subject: WorkshopTavernApplyPlanFailureSubjectV1 | null;
  readonly evidence: WorkshopTavernApplyPlanFailureEvidenceV1 | null;

  constructor(
    readonly reason: WorkshopTavernApplyPlanFailureReasonV1,
    options?: ErrorOptions & Readonly<{
      subject?: WorkshopTavernApplyPlanFailureSubjectV1;
      evidence?: WorkshopTavernApplyPlanFailureEvidenceV1;
    }>,
  ) {
    super('Workshop Tavern apply plan is invalid', options);
    this.name = 'WorkshopTavernApplyPlanFailure';
    this.subject = options?.subject ?? null;
    this.evidence = options?.evidence ?? null;
  }
}

function planFailure(reason: WorkshopTavernApplyPlanFailureReasonV1): never {
  throw new WorkshopTavernApplyPlanFailure(reason);
}

/** Rejects one package check with its own reason; the message stays the cause. */
function packageRejection(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
  message: string,
  packageId: string,
  entryId: string | null = null,
  evidence?: WorkshopTavernApplyPlanFailureEvidenceV1,
): never {
  throw new WorkshopTavernApplyPlanFailure(reason, {
    cause: new TypeError(message),
    subject: { packageId, entryId },
    ...(evidence === undefined ? {} : { evidence }),
  });
}

/** The safe, locale-free summary of a plan failure for verdicts and replies. */
export function workshopTavernApplyPlanRejectionV1(
  error: unknown,
): LocalPreviewTavernApplyRejectionV1 {
  if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
    return Object.freeze({
      reason: 'plan-contract-invalid',
      packageId: null,
      entryId: null,
    });
  }
  return Object.freeze({
    reason: error.reason,
    packageId: error.subject?.packageId ?? null,
    entryId: error.subject?.entryId ?? null,
    ...(error.evidence === null ? {} : { evidence: error.evidence }),
  });
}

function withPlanFailureReason<Result>(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
  create: () => Result,
): Result {
  try {
    return create();
  } catch (error) {
    if (error instanceof WorkshopTavernApplyPlanFailure) throw error;
    throw new WorkshopTavernApplyPlanFailure(reason, { cause: error });
  }
}

function exactInstalledRelease(
  input: TavernPlanBaseInput,
  release: WorkshopTavernPlanReleaseV1,
): TavernInstalledPackage | null {
  const candidates = input.snapshot.tavern?.installation?.packages.filter(
    ({ packageId }) => packageId === release.packageId,
  ) ?? [];
  if (candidates.length > 1) {
    return packageRejection(
      'installed-package-ambiguous',
      'Workshop Tavern installed package identity is ambiguous',
      release.packageId,
    );
  }
  const installed = candidates[0];
  return isWorkshopTavernPlanReleaseExactV1(installed, release) ? installed : null;
}

function exactRecognizedRelease(
  input: TavernPlanBaseInput,
  release: WorkshopTavernPlanReleaseV1,
): InstalledPackageReleaseRecognitionV1 | null {
  const candidates = input.recognition.releases.filter((candidate) => (
    candidate.packageId === release.packageId
    && candidate.version === release.version
    && candidate.artifactSha256 === release.artifactSha256
  ));
  if (candidates.length > 1) {
    return packageRejection(
      'physical-release-ambiguous',
      'Workshop Tavern physical release identity is ambiguous',
      release.packageId,
    );
  }
  return candidates[0] ?? null;
}

type InstallableReleaseEntry = WorkshopInstallableEntry<ReleaseDocument['entries'][string]>;

/**
 * The signed inventory order of the entries the host installs. Entries of
 * other kinds never reach a plan; an ordered ID the document lacks keeps an
 * undefined definition so the caller rejects it.
 */
function installableInventory(
  document: ReleaseDocument,
): readonly (readonly [string, InstallableReleaseEntry | undefined])[] {
  return workshopReleaseInventoryEntryIds(document.ordering).flatMap((entryId) => {
    const definition = document.entries[entryId];
    return definition === undefined || isWorkshopInstallableEntry(definition)
      ? [[entryId, definition] as const]
      : [];
  });
}

/**
 * Whether the ledger lists the signed release completely and in order, which
 * current content needs before it can stand for that release. The host checks
 * plan targets against the verified material with the same exact rule. It is
 * not the host's validateExistingInventory (Scripts controller/inventory.ts),
 * which compares the captured physical entries with the Ledger at capture.
 */
function installedReleaseInventoryMatchesDocument(
  installed: TavernInstalledPackage,
  document: ReleaseDocument,
): boolean {
  const signed: Readonly<{
    entryId: string;
    kind: TavernInstalledPackage['entries'][number]['kind'];
  }>[] = [];
  for (const [entryId, definition] of installableInventory(document)) {
    if (definition === undefined) return false;
    signed.push({ entryId, kind: definition.type });
  }
  return isWorkshopTavernEntryInventoryExactV1(installed.entries, signed);
}

/**
 * Whether the Ledger's entity metadata equals the signed ReleaseDocument, so
 * the plan may omit evidence for the release. The host, which then has no
 * signed material, only checks that the reused metadata is present
 * (exactReusableEntityMetadata in Scripts controller/plan-materialization.ts);
 * the two differ on purpose.
 */
function installedReleaseMetadataIsReusable(
  installed: TavernInstalledPackage,
  document: ReleaseDocument,
): boolean {
  return installed.entries.every((entry) => {
    const definition = document.entries[entry.entryId];
    if (
      definition === undefined
      || !isWorkshopInstallableEntry(definition)
      || entry.kind !== definition.type
    ) return false;
    // Only Worldbook and character entries record entity metadata.
    return previewerEntryKind(definition.type).reusesLedgerMetadata(entry, definition);
  });
}

type CurrentRegexId = Readonly<{ regexId: string; sourceIndex: number }>;

function currentRegexIds(
  input: TavernPlanBaseInput,
): ReadonlyMap<string, CurrentRegexId> {
  const ids = new Map<string, CurrentRegexId>();
  for (const release of input.recognition.releases) {
    for (const entry of release.entries) {
      const regexSources = entry.sources.filter(({ kind }) => kind === 'regex');
      if (regexSources.length === 0) continue;
      const evidence = (
        basis: Parameters<typeof workshopTavernRegexIdentityEvidence>[1]['basis'],
        candidateSourceIndexes: readonly number[],
      ) => workshopTavernRegexIdentityEvidence(input, {
        basis,
        release,
        entryId: entry.entryId,
        candidateSourceIndexes,
      });
      if (regexSources.length !== 1) {
        return packageRejection(
          'regex-ownership-ambiguous',
          'Workshop Tavern Regex ownership is ambiguous',
          release.packageId,
          entry.entryId,
          evidence(
            'one-regex-source-per-entry',
            regexSources.map(({ sourceIndex }) => sourceIndex),
          ),
        );
      }
      const sourceIndex = regexSources[0]!.sourceIndex;
      const projection = input.snapshot.projection.regexes[sourceIndex];
      if (!projection?.locator) {
        return packageRejection(
          'regex-locator-unavailable',
          'Workshop Tavern Regex locator is unavailable',
          release.packageId,
          entry.entryId,
          evidence('readable-regex-locator', [sourceIndex]),
        );
      }
      const key = `${release.packageId}\u0000${entry.entryId}`;
      const prior = ids.get(key);
      if (prior !== undefined && prior.regexId !== projection.locator.sourceId) {
        return packageRejection(
          'regex-identity-contradictory',
          'Workshop Tavern Regex identity is contradictory',
          release.packageId,
          entry.entryId,
          evidence('one-regex-id-per-entry', [prior.sourceIndex, sourceIndex]),
        );
      }
      ids.set(key, { regexId: projection.locator.sourceId, sourceIndex });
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
  input: TavernProposalPlanInput,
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
  input: TavernProposalPlanInput,
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
): readonly CardRegexChange[] {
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
  const packageRegexIds = new Set(
    [...installedRegexIds.values()].map(({ regexId }) => regexId),
  );
  const changes: CardRegexChange[] = [];
  const groups = input.binding.regexImplementationGroups ?? [];

  for (const group of groups) {
    const sourceProposal = proposalComponents.get(group.sourceComponentId);
    const generatedProposal = proposalComponents.get(group.generatedComponentId);
    if (
      group.observation.kind === 'unavailable'
      && sourceProposal === undefined
      && generatedProposal === undefined
    ) continue;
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
    const implementation: CardRegexChange['implementation'] =
      replacingImplementation
        ? {
            sourceComponentId: group.observation.componentId as CardRegexImplementation[
              'sourceComponentId'
            ],
            targetComponentId: targetComponent.id as CardRegexImplementation[
              'targetComponentId'
            ],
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
      // Every apply that keeps the Workshop implementation upgrades a member
      // still carrying an earlier reviewed generated body to the Manifest's
      // current one. User edits and the Legacy implementation keep their bytes.
      const upgrading = !replacingImplementation
        && !targetUsesSource
        && member.contentMatch === 'superseded';
      if (
        !replacingImplementation
        && !upgrading
        && member.enabled === targetEntry.enabled
      ) {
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
          content: replacingImplementation || upgrading
            ? targetObservable.content
            : member.currentContent,
        },
        implementation: upgrading
          ? {
              sourceComponentId: targetComponent.id as CardRegexImplementation[
                'sourceComponentId'
              ],
              targetComponentId: targetComponent.id as CardRegexImplementation[
                'targetComponentId'
              ],
            }
          : implementation,
      }];
    });
    changes.push(...members);
  }
  return Object.freeze(changes);
}

function createBuiltinCardChanges(
  input: TavernProposalPlanInput,
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
): Readonly<{
  builtinRegexChanges: readonly CardRegexChange[];
  builtinScriptChanges: readonly { sourceId: string; initialEnabled: boolean; targetEnabled: boolean }[];
  primarySwitches: readonly PrimaryWorldbookChange[];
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
  const installedPhysicalRegexIds = new Set(
    [...installedRegexIds.values()].map(({ regexId }) => regexId),
  );
  const builtinRegexChanges: CardRegexChange[] = [];
  const builtinScriptChanges: { sourceId: string; initialEnabled: boolean; targetEnabled: boolean }[] = [];
  const primarySwitches: PrimaryWorldbookChange[] = [];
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
    if (available?.preservable) {
      const actual = input.proposal.actual?.components.find(candidate => candidate.id === component.id);
      if (!proposed || !actual || proposed.version !== actual.version
        || proposed.entries.length !== actual.entries.length
        || proposed.entries.some(entry => !actual.entries.some(prior => prior.entryId === entry.entryId
          && prior.kind === entry.kind && (prior.enabled !== null || entry.enabled === null)))) {
        return planFailure('card-recognition-invalid');
      }
    }
    if (proposed === undefined && available?.addressable === false) {
      // Never clear a selected owner while an ambiguous member may still run.
      if (input.proposal.actual?.components.some(({ id }) => id === component.id)) {
        return planFailure('card-recognition-invalid');
      }
      continue;
    }
    if (
      available === undefined
      || (!available.addressable && !available.preservable)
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
      // New catalog members absent from this card have no physical switch.
      if (proposed === undefined && (!binding || binding.status === 'unmatched'
        || binding.status === 'unreadable' || binding.status === 'unavailable')) continue;
      if ((binding?.enabled ?? null) === targetEnabled) continue;
      if (
        !binding
        || (binding.status !== 'exact' && binding.status !== 'modified' && binding.status !== 'unverified')
        || typeof binding.sourceIndex !== 'number'
        || typeof binding.enabled !== 'boolean'
        || typeof targetEnabled !== 'boolean'
      ) {
        return planFailure('card-recognition-invalid');
      }

      if (binding.kind === 'script') {
        const projection = input.snapshot.projection.scripts[binding.sourceIndex];
        const source = tavern?.scriptSources[binding.sourceIndex];
        const definition = definitions.get(entryId);
        if (!source || source.managed !== null || !projection
          || definition?.kind !== 'script' || projection.locator.sourceId !== definition.sourceBinding.sourceId
          || sourceIds.has(source.sourceId)) return planFailure('card-recognition-invalid');
        sourceIds.add(source.sourceId);
        builtinScriptChanges.push({ sourceId: source.sourceId, initialEnabled: binding.enabled, targetEnabled });
        continue;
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
      primarySwitches.push({
        sourceId: source.sourceId,
        initialEnabled: binding.enabled,
        targetEnabled,
      });
    }
  }

  const implementationChanges = withPlanFailureReason(
    'builtin-regex-change-invalid',
    () => builtinRegexImplementationChanges(input, installedRegexIds),
  );
  return Object.freeze({
    builtinScriptChanges: Object.freeze(builtinScriptChanges),
    builtinRegexChanges: Object.freeze([
      ...builtinRegexChanges,
      ...implementationChanges,
    ]),
    primarySwitches: Object.freeze(primarySwitches),
  });
}

function capturedComponentSelection(
  snapshot: LocalSnapshotV1,
) {
  const selection = snapshot.tavern?.componentSelection;
  return selection === null || selection === undefined
    ? null
    : {
        coreVersion: selection.coreVersion,
        cardManifestHash: selection.cardManifestHash,
        selectedComponentIds: [...selection.selectedComponentIds],
      };
}

function requireAvailableEvidenceRelease(
  input: Pick<TavernPlanBaseInput, 'index'>,
  release: WorkshopTavernPlanReleaseV1,
): WorkshopTavernReleaseIdentityV1 {
  const registryPackage = input.index.packages.find(
    ({ packageId }) => packageId === release.packageId,
  );
  const registryRelease = registryPackage?.availability === 'available'
    ? registryPackage.releases.find(({ version }) => version === release.version)
    : undefined;
  const identity: WorkshopTavernReleaseIdentityV1 | null =
    registryRelease?.availability === 'available'
      ? {
          packageId: release.packageId,
          version: release.version,
          artifact: registryRelease.artifact,
          releaseDocumentSha256: registryRelease.releaseDocument.sha256,
        }
      : null;
  if (identity === null || !matchesWorkshopTavernRegistryReleaseV1(release, identity)) {
    return packageRejection(
      'release-evidence-unavailable',
      'Workshop Tavern evidence release is unavailable',
      release.packageId,
    );
  }
  return identity;
}

/**
 * A plan package names the entry-content version of its signed
 * ReleaseDocument, which the host checks; a source known only from the
 * Installation Ledger names the lowest version its inventory needs.
 */
function planPackageContentVersion(
  document: ReleaseDocument | undefined,
  entries: readonly Readonly<{ kind: WorkshopTavernPlanSourcePackageV2['entries'][number]['kind'] }>[],
): WorkshopEntryContentVersion {
  return document?.contentVersion ?? lowestWorkshopEntryContentVersion(entries.map(({ kind }) => ({ type: kind })));
}

function hydratedReleaseLookup(
  closure: HydratedReleaseDocumentClosureV1 | null,
): ReadonlyMap<string, HydratedReleaseDocumentV1> {
  return new Map((closure?.releases ?? []).map((release) => (
    [
      workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version),
      release,
    ] as const
  )));
}

function installedPackageLookup(
  snapshot: LocalSnapshotV1,
): ReadonlyMap<string, TavernInstalledPackage> {
  const packages = snapshot.tavern?.installation?.packages ?? [];
  const installed = new Map(packages.map((pkg) => (
    [pkg.packageId, pkg] as const
  )));
  if (installed.size !== packages.length) {
    throw new WorkshopTavernApplyPlanFailure('installed-package-ambiguous', {
      cause: new TypeError('Workshop Tavern installed package inventory is ambiguous'),
    });
  }
  return installed;
}

function exactInstalledPackageForRecognition(
  installedByPackageId: ReadonlyMap<string, TavernInstalledPackage>,
  recognized: InstalledPackageReleaseRecognitionV1,
): TavernInstalledPackage | undefined {
  const installed = installedByPackageId.get(recognized.packageId);
  return installed !== undefined
    && recognized.version === installed.version
    && installed.artifactSha256.startsWith(recognized.artifactSha256Prefix)
    && (
      recognized.artifactSha256 === null
      || recognized.artifactSha256 === installed.artifactSha256
    )
    ? installed
    : undefined;
}

function requireSignedSourceReleaseEvidence(
  input: WorkshopTavernApplySourceInputV1,
  documents: ReadonlyMap<string, HydratedReleaseDocumentV1>,
  recognized: InstalledPackageReleaseRecognitionV1,
): SignedSourceReleaseEvidence {
  if (
    recognized.status !== 'available'
    || recognized.artifactSha256 === null
  ) {
    return packageRejection(
      'unmanaged-source-unverifiable',
      'Workshop Tavern unmanaged source is unverifiable',
      recognized.packageId,
    );
  }
  const registryPackage = input.index.packages.find(
    (pkg) => pkg.packageId === recognized.packageId,
  );
  const registryRelease = registryPackage?.availability === 'available'
    ? registryPackage.releases.find(
        ({ version }) => version === recognized.version,
      )
    : undefined;
  const hydrated = documents.get(workshopTavernReleaseCoordinateKeyV1(
    recognized.packageId,
    recognized.version,
  ));
  if (
    registryRelease?.availability !== 'available'
    || registryRelease.artifact.sha256 !== recognized.artifactSha256
    || hydrated === undefined
  ) {
    return packageRejection(
      'unmanaged-source-evidence-missing',
      'Workshop Tavern unmanaged source evidence is missing',
      recognized.packageId,
      null,
      workshopTavernUnavailableInputEvidence(input.snapshot, [
        ...(registryRelease?.availability === 'available' ? [] : ['registry-release' as const]),
        ...(registryRelease?.availability === 'available'
          && registryRelease.artifact.sha256 !== recognized.artifactSha256
          ? ['registry-artifact-match' as const] : []),
        ...(hydrated === undefined ? ['hydrated-release-document' as const] : []),
      ]),
    );
  }
  return Object.freeze({
    release: Object.freeze({
      packageId: recognized.packageId,
      version: recognized.version,
      artifactSha256: registryRelease.artifact.sha256,
      releaseDocumentSha256: registryRelease.releaseDocument.sha256,
    }),
    hydrated,
  });
}

function regexSourceIndexes(
  recognition: InstalledPackageReleaseRecognitionV1,
  entryId: string,
): readonly number[] {
  return recognition.entries
    .filter((entry) => entry.entryId === entryId)
    .flatMap(({ sources }) => sources)
    .filter(({ kind }) => kind === 'regex')
    .map(({ sourceIndex }) => sourceIndex);
}

function sourceEntryEnabled(
  input: WorkshopTavernApplySourceInputV1,
  recognition: InstalledPackageReleaseRecognitionV1,
  entryId: string,
  kind: WorkshopTavernPlanSourcePackageV2['entries'][number]['kind'],
): boolean {
  const claim = recognition.entries.find((entry) => entry.entryId === entryId);
  const source = claim?.sources[0];
  const sourceKind = installedEntrySourceKindV1(kind);
  if (
    claim?.sources.length !== 1
    || source?.kind !== sourceKind
  ) {
    return packageRejection(
      'source-entry-ambiguous',
      'Workshop Tavern source entry is ambiguous',
      recognition.packageId,
      entryId,
      // Ambiguous character Regex sources carry the Regex identity evidence.
      sourceKind === 'regex'
        ? workshopTavernRegexIdentityEvidence(input, {
            basis: 'one-regex-source-per-entry',
            release: recognition,
            entryId,
            candidateSourceIndexes: regexSourceIndexes(recognition, entryId),
          })
        : undefined,
    );
  }
  const projection = previewerEntrySource(source.kind).projections(input.snapshot)[
    source.sourceIndex
  ];
  if (typeof projection?.enabled !== 'boolean') {
    return packageRejection(
      'source-entry-switch-unavailable',
      'Workshop Tavern source entry switch is unavailable',
      recognition.packageId,
      entryId,
    );
  }
  return projection.enabled;
}

function createSourcePackages(
  input: WorkshopTavernApplySourceInputV1,
  evidenceKeys: Set<string>,
): readonly WorkshopTavernPlanSourcePackageV2[] {
  const installation = input.snapshot.tavern?.installation;
  const installedByPackageId = installedPackageLookup(input.snapshot);

  let hasWithdrawnSource = false;
  for (const installed of installation?.packages ?? []) {
    const registryPackage = input.index.packages.find(
      ({ packageId }) => packageId === installed.packageId,
    );
    const withdrawn = registryPackage?.availability === 'withdrawn'
      && registryPackage.releases.some((release) => (
        release.version === installed.version
        && release.artifact.sha256 === installed.artifactSha256
      ));
    if (!withdrawn) continue;
    hasWithdrawnSource = true;
    if (!isWorkshopTavernLedgerPackageInventoryExactV1(
      input.snapshot,
      installed,
      input.recognition,
    )) {
      return packageRejection(
        'withdrawn-source-inventory-mismatch',
        'Workshop Tavern withdrawn source inventory is not exact',
        installed.packageId,
        null,
        workshopTavernEntryInventoryEvidence(input.snapshot, {
          comparison: 'ledger-against-recognized',
          release: installed,
          // Kinds as physical sources: a character entry lives in a worldbook.
          expected: installed.entries.map(({ entryId, kind }) => ({
            entryId,
            kind: installedEntrySourceKindV1(kind),
          })),
          observed: input.recognition.releases
            .filter(({ packageId }) => packageId === installed.packageId)
            .flatMap(({ entries }) => entries.map(({ entryId, sources }) => (
              sources.length === 1 ? { entryId, kind: sources[0]!.kind } : entryId
            ))),
          ordered: false,
        }),
      );
    }
  }
  if (
    hasWithdrawnSource
    && !isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(
      input.snapshot,
      input.recognition,
    )
  ) {
    throw new WorkshopTavernApplyPlanFailure('withdrawn-source-not-ledger-covered', {
      cause: new TypeError(
        'Workshop Tavern withdrawn source inventory is not Ledger-covered',
      ),
    });
  }

  const documents = hydratedReleaseLookup(input.evidenceClosure);
  const packages: WorkshopTavernPlanSourcePackageV2[] = [];
  let observations: LocalPreviewTavernObservationsV1 | undefined;

  for (const recognized of input.recognition.releases) {
    const exactInstalled = exactInstalledPackageForRecognition(
      installedByPackageId,
      recognized,
    );
    const allowedLedgerDiagnostic = exactInstalled !== undefined
      && recognized.diagnostics.every(
        ({ code }) => code === 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT',
      );
    if (recognized.diagnostics.length !== 0 && !allowedLedgerDiagnostic) {
      return packageRejection(
        'source-marker-inventory-invalid',
        'Workshop Tavern source marker inventory is invalid',
        recognized.packageId,
      );
    }

    let release: WorkshopTavernPlanReleaseV1;
    let signedDocument: ReleaseDocument | undefined;
    let inventory: readonly Readonly<{
      entryId: string;
      kind: WorkshopTavernPlanSourcePackageV2['entries'][number]['kind'];
    }>[];
    if (exactInstalled !== undefined) {
      release = {
        packageId: exactInstalled.packageId,
        version: exactInstalled.version,
        artifactSha256: exactInstalled.artifactSha256,
        releaseDocumentSha256: exactInstalled.releaseDocumentSha256,
      };
      if (recognized.status === 'withdrawn') {
        inventory = exactInstalled.entries.map(
          ({ entryId, kind }) => ({ entryId, kind }),
        );
      } else {
        const recognizedEntryIds = new Set(
          recognized.entries.map(({ entryId }) => entryId),
        );
        inventory = exactInstalled.entries
          .filter(({ entryId }) => recognizedEntryIds.has(entryId))
          .map(({ entryId, kind }) => ({ entryId, kind }));
      }
      // The Controller admits a Regex the Ledger does not record only as the
      // shared rule's stand-in, so the source carries the signed release the
      // rule is evaluated against here.
      if (localPreviewUnrecordedLedgerRegexEntryIdsV1(
        input.snapshot,
        recognized,
      ).size > 0) {
        const key = workshopTavernReleaseCoordinateKeyV1(
          release.packageId,
          release.version,
        );
        const hydrated = documents.get(key);
        if (hydrated === undefined) {
          return packageRejection(
            'unrecorded-regex-evidence-missing',
            'Workshop Tavern unrecorded Regex evidence is missing',
            release.packageId,
            null,
            workshopTavernUnavailableInputEvidence(input.snapshot, ['hydrated-release-document']),
          );
        }
        const evidence = requireAvailableEvidenceRelease(input, release);
        for (const [entryId, result] of resolveLocalPreviewUnrecordedLedgerRegexesV1(
          input.snapshot,
          recognized,
          {
            release: {
              packageId: evidence.packageId,
              version: evidence.version,
              artifactSha256: evidence.artifact.sha256,
              releaseDocumentSha256: evidence.releaseDocumentSha256,
            },
            document: hydrated.document,
          },
        )) {
          if (result.status !== 'stand-in') {
            return packageRejection(
              'unrecorded-regex-not-signed',
              'Workshop Tavern unrecorded Regex cannot stand in for its entry',
              release.packageId,
              entryId,
              workshopTavernRegexIdentityEvidence(input, {
                basis: 'ledger-recorded-regex-id',
                release,
                entryId,
                candidateSourceIndexes: regexSourceIndexes(recognized, entryId),
                ...(result.status === 'rejected' ? { standInRejection: result.reason } : {}),
              }),
            );
          }
        }
        evidenceKeys.add(key);
      }
    } else {
      const signed = requireSignedSourceReleaseEvidence(
        input,
        documents,
        recognized,
      );
      const document = signed.hydrated.document;
      signedDocument = document;
      const recognizedEntryIds = new Set(
        recognized.entries.map(({ entryId }) => entryId),
      );
      const orderedEntries = installableInventory(document)
        .filter(([entryId]) => recognizedEntryIds.has(entryId));
      const observed = observations ??= localPreviewTavernObservationsV1(
        input.snapshot,
      );
      inventory = orderedEntries.map(([entryId, definition]) => {
        if (definition === undefined) {
          return packageRejection(
            'unmanaged-source-entry-unsigned',
            'Workshop Tavern unmanaged source entry is unsigned',
            recognized.packageId,
            entryId,
          );
        }
        // A script carries no marker; only a captured Ledger can claim one.
        const signedMarker = previewerEntryKind(definition.type).signedMarker?.(definition);
        if (signedMarker === undefined) {
          return packageRejection(
            'unmanaged-source-entry-not-signed',
            'Workshop Tavern unmanaged source cannot claim a script',
            recognized.packageId,
            entryId,
          );
        }
        // The Controller proves this release only by its marker entries.
        const result = resolveWorkshopTavernMarkerSourceEntryV1({
          release: signed.release,
          package: document.package,
          entryId,
          signed: signedMarker,
          ...observed,
        });
        if (result.status !== 'exact') {
          return packageRejection(
            'unmanaged-source-entry-not-signed',
            'Workshop Tavern unmanaged source entry does not match its signed release',
            recognized.packageId,
            entryId,
          );
        }
        return { entryId, kind: definition.type };
      });
      release = signed.release;
      evidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(
        release.packageId,
        release.version,
      ));
    }

    if (
      inventory.length === 0
      || inventory.length !== recognized.entries.length
      || new Set(inventory.map(({ entryId }) => entryId)).size
        !== inventory.length
    ) {
      return packageRejection(
        'source-entry-inventory-incomplete',
        'Workshop Tavern source entry inventory is incomplete',
        recognized.packageId,
        null,
        workshopTavernEntryInventoryEvidence(input.snapshot, {
          comparison: 'source-against-recognized',
          release,
          expected: recognized.entries.map(({ entryId }) => entryId),
          observed: inventory.map(({ entryId }) => entryId),
          ordered: false,
        }),
      );
    }
    signedDocument ??= documents.get(workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version))
      ?.document;
    // The plan schema checks the kinds against the tag when the plan is built.
    packages.push({
      release,
      contentVersion: planPackageContentVersion(signedDocument, inventory),
      entries: inventory.map(({ entryId, kind }) => ({
        entryId,
        kind,
        enabled: sourceEntryEnabled(input, recognized, entryId, kind),
      })),
    } as WorkshopTavernPlanSourcePackageV2);
  }
  return Object.freeze(packages);
}

/**
 * Runs the source-package checks before advertising an apply capability.
 * The logical plan also validates source packages when it builds the draft.
 * Null means the source packages can be planned; otherwise the rejected check.
 */
export function preflightWorkshopTavernApplySourceV1(
  input: WorkshopTavernApplySourceInputV1,
): LocalPreviewTavernApplyRejectionV1 | null {
  if (input.evidenceClosure === null) {
    const evidence = workshopTavernUnavailableInputEvidence(input.snapshot, [
      'release-evidence-closure',
    ]);
    return Object.freeze({
      reason: 'source-evidence-unavailable',
      packageId: null,
      entryId: null,
      ...(evidence === undefined ? {} : { evidence }),
    });
  }
  try {
    createSourcePackages(input, new Set());
    return null;
  } catch (error) {
    return workshopTavernApplyPlanRejectionV1(
      error instanceof WorkshopTavernApplyPlanFailure
        ? error
        : new WorkshopTavernApplyPlanFailure('package-plan-invalid', { cause: error }),
    );
  }
}

type TargetPackageInput = Pick<LocalPreviewProposedPackageV1,
  'id' | 'version' | 'artifactSha256' | 'availability' | 'installationOwnership'
> & Readonly<{
  entries: readonly Readonly<{ entryId: string; enabled: boolean | null }>[];
}>;

function createTargetPackage(
  input: TavernPlanBaseInput,
  proposed: TargetPackageInput,
  packageContent: LocalPreviewPackageContentStateV1 | undefined,
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
  evidenceKeys: Set<string>,
): WorkshopTavernPlanTargetPackageV2 {
  if (
    proposed.version === null
    || proposed.artifactSha256 === null
    || proposed.availability !== 'available'
    || proposed.entries.some(({ enabled }) => enabled === null)
  ) {
    return packageRejection(
      'package-target-unresolved',
      'Workshop Tavern package target is unresolved',
      proposed.id,
    );
  }
  const registryPackage = input.index.packages.find(({ packageId }) => packageId === proposed.id);
  const indexRelease = registryPackage?.availability === 'available'
    ? registryPackage.releases.find(
        ({ version }) => version === proposed.version,
      )
    : undefined;
  const hydrated = input.evidenceClosure?.releases.find(({ packageId, version }) => (
    packageId === proposed.id && version === proposed.version
  ));
  if (
    indexRelease?.availability !== 'available'
    || indexRelease.artifact.sha256 !== proposed.artifactSha256
    || hydrated === undefined
  ) {
    return packageRejection(
      'target-release-evidence-incomplete',
      'Workshop Tavern target release evidence is incomplete',
      proposed.id,
      null,
      workshopTavernUnavailableInputEvidence(input.snapshot, [
        ...(indexRelease?.availability === 'available' ? [] : ['registry-release' as const]),
        ...(indexRelease?.availability === 'available'
          && indexRelease.artifact.sha256 !== proposed.artifactSha256
          ? ['registry-artifact-match' as const] : []),
        ...(hydrated === undefined ? ['hydrated-release-document' as const] : []),
      ]),
    );
  }
  const document = hydrated.document;
  const release: WorkshopTavernPlanReleaseV1 = {
    packageId: proposed.id,
    version: proposed.version,
    artifactSha256: indexRelease.artifact.sha256,
    releaseDocumentSha256: indexRelease.releaseDocument.sha256,
  };
  const installed = exactInstalledRelease(input, release);
  const recognized = exactRecognizedRelease(input, release);
  const physicalEntryIds = new Set(
    recognized?.entries.map(({ entryId }) => entryId) ?? [],
  );
  if (physicalEntryIds.size !== (recognized?.entries.length ?? 0)) {
    return packageRejection(
      'physical-inventory-ambiguous',
      'Workshop Tavern physical entry inventory is ambiguous',
      proposed.id,
      null,
      workshopTavernEntryInventoryEvidence(input.snapshot, {
        comparison: 'physical-unique',
        release,
        expected: [...physicalEntryIds],
        observed: recognized?.entries.map(({ entryId }) => entryId) ?? [],
        ordered: false,
      }),
    );
  }
  let bodyIntent: ReturnType<
    typeof projectLocalPreviewPackageBodyIntentV1
  > | null = null;
  if (recognized !== null) {
    if (packageContent === undefined) {
      return packageRejection(
        'package-body-state-unavailable',
        'Workshop Tavern current package body state is unavailable',
        proposed.id,
        null,
        workshopTavernUnavailableInputEvidence(input.snapshot, ['package-body-state']),
      );
    }
    bodyIntent = projectLocalPreviewPackageBodyIntentV1(packageContent);
  }
  const intentByEntryId = new Map(bodyIntent?.entries.map((entry) => (
    [entry.entryId, entry] as const
  )) ?? []);
  const enabledByEntryId = new Map(proposed.entries.map((entry) => (
    [entry.entryId, entry.enabled] as const
  )));
  const orderedEntries = installableInventory(document);
  const orderedEntryIds = orderedEntries.map(([entryId]) => entryId);
  // Only a host that captured and can write Helper's character collection
  // installs scripts; an older Scripts host never receives such a plan.
  const unsupportedScript = input.snapshot.coverage.characterScripts
    ? undefined
    : orderedEntries.find(([, entry]) => (
      entry !== undefined && previewerEntryKind(entry.type).source.kind === 'script'
    ))?.[0];
  if (unsupportedScript !== undefined) {
    const scriptsUnreadable = input.snapshot.tavern?.diagnostics.some(
      ({ code }) => code === 'third-party-scripts-unreadable',
    ) ?? false;
    return packageRejection(
      scriptsUnreadable ? 'target-scripts-unreadable' : 'target-scripts-unsupported',
      scriptsUnreadable
        ? 'Workshop Tavern character scripts could not be read'
        : 'Workshop Tavern host has not provided character script installation support',
      proposed.id,
      unsupportedScript,
    );
  }
  const physicalInventoryIsExact = physicalEntryIds.size === orderedEntryIds.length
    && orderedEntryIds.every((entryId) => physicalEntryIds.has(entryId));
  // The host decides recoverability at capture (validateRecoverableInventory
  // in Scripts controller/inventory.ts) and reports it as this diagnostic, so
  // Local Preview reads the verdict instead of deriving its own.
  const recoveryRequired = input.snapshot.tavern?.diagnostics.some(
    ({ code }) => code === 'installation-recovery-required',
  ) ?? false;
  if (
    installed !== null
    && !physicalInventoryIsExact
    && !recoveryRequired
  ) {
    return packageRejection(
      'physical-inventory-not-recoverable',
      'Workshop Tavern incomplete physical inventory is not recoverable',
      proposed.id,
      null,
      workshopTavernEntryInventoryEvidence(input.snapshot, {
        comparison: 'physical-against-signed',
        release,
        expected: orderedEntryIds,
        observed: [...physicalEntryIds],
        ordered: false,
      }),
    );
  }
  if (bodyIntent !== null) {
    const bodyIntentEntryIds = new Set(
      bodyIntent.entries.map(({ entryId }) => entryId),
    );
    if (
      bodyIntent.packageId !== proposed.id
      || bodyIntent.version !== proposed.version
      || bodyIntentEntryIds.size !== bodyIntent.entries.length
      || bodyIntentEntryIds.size !== physicalEntryIds.size
      || bodyIntent.entries.some(({ entryId }) => (
        !physicalEntryIds.has(entryId)
        || document.entries[entryId] === undefined
      ))
      || [...physicalEntryIds].some((entryId) => (
        !bodyIntentEntryIds.has(entryId)
      ))
    ) {
      return packageRejection(
        'package-body-intent-mismatch',
        'Workshop Tavern package body intent is not exact',
        proposed.id,
        null,
        workshopTavernEntryInventoryEvidence(input.snapshot, {
          comparison: 'body-intent-against-physical',
          release,
          expected: [...physicalEntryIds],
          observed: bodyIntent.entries.map(({ entryId }) => entryId),
          ordered: false,
        }),
      );
    }
  }

  const entries: WorkshopTavernPlanTargetPackageV2['entries'][number][] = [];
  for (const [entryId, definition] of orderedEntries) {
    const enabled = enabledByEntryId.get(entryId);
    const intent = intentByEntryId.get(entryId);
    if (
      definition === undefined
      || typeof enabled !== 'boolean'
      || (intent !== undefined && intent.kind !== definition.type)
    ) {
      return packageRejection(
        'target-entry-incomplete',
        'Workshop Tavern target entry is incomplete',
        proposed.id,
        entryId,
      );
    }
    entries.push({
      entryId,
      kind: definition.type,
      enabled,
      body: intent?.body ?? { mode: 'restore-signed' },
    });
  }
  if (
    entries.length !== proposed.entries.length
    || new Set(entries.map(({ entryId }) => entryId)).size !== entries.length
  ) {
    return packageRejection(
      'target-inventory-mismatch',
      'Workshop Tavern target inventory is not exact',
      proposed.id,
      null,
      workshopTavernEntryInventoryEvidence(input.snapshot, {
        comparison: 'target-against-proposal',
        release,
        expected: proposed.entries.map(({ entryId }) => entryId),
        observed: entries.map(({ entryId }) => entryId),
        ordered: false,
      }),
    );
  }

  const installedInventoryIsExact = installed !== null
    && installedReleaseInventoryMatchesDocument(installed, document);
  if (installed !== null && !installedInventoryIsExact) {
    return packageRejection(
      'installed-inventory-mismatch',
      'Workshop Tavern installed inventory does not match the target release',
      proposed.id,
      null,
      workshopTavernEntryInventoryEvidence(input.snapshot, {
        comparison: 'ledger-against-signed',
        release,
        expected: orderedEntries.map(([entryId, definition]) => (
          definition === undefined ? entryId : { entryId, kind: definition.type }
        )),
        observed: installed.entries.map(({ entryId, kind }) => ({ entryId, kind })),
        ordered: true,
      }),
    );
  }
  const ledgerPackage = input.snapshot.tavern?.installation?.packages.find(
    ({ packageId }) => packageId === proposed.id,
  );
  for (const entry of entries) {
    if (entry.body.mode !== 'preserve-current') continue;
    const recordedEntry = ledgerPackage?.entries.find(({ entryId }) => entryId === entry.entryId);
    const current = installedRegexIds.get(`${proposed.id}\u0000${entry.entryId}`);
    if (!physicalEntryIds.has(entry.entryId)) {
      return packageRejection(
        'preserved-entry-not-physical',
        'Workshop Tavern preserve intent does not match physical inventory',
        proposed.id,
        entry.entryId,
        workshopTavernEntryInventoryEvidence(input.snapshot, {
          comparison: 'preserve-intent-against-physical',
          release,
          expected: entries
            .filter(({ body }) => body.mode === 'preserve-current')
            .map(({ entryId }) => entryId),
          observed: [...physicalEntryIds],
          ordered: false,
        }),
      );
    }
    if (!preservesWorkshopTavernLedgerRegexV1({
      release,
      installed: ledgerPackage,
      recordedRegexId: ledgerRegexEntry(recordedEntry)?.regexId ?? null,
      currentRegexId: current?.regexId ?? null,
    })) {
      return packageRejection(
        'preserved-regex-id-mismatch',
        'Workshop Tavern preserved Regex ID does not match the Installation Ledger',
        proposed.id,
        entry.entryId,
        workshopTavernRegexIdentityEvidence(input, {
          basis: 'ledger-recorded-regex-id',
          release,
          entryId: entry.entryId,
          candidateSourceIndexes: current === undefined ? [] : [current.sourceIndex],
        }),
      );
    }
  }
  if (
    entries.some(({ body }) => body.mode === 'restore-signed')
    || installed === null
    || !installedInventoryIsExact
    || !installedReleaseMetadataIsReusable(installed, document)
  ) {
    evidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(
      release.packageId,
      release.version,
    ));
  }
  return {
    release,
    installationOwnership: proposed.installationOwnership,
    contentVersion: document.contentVersion,
    entries,
  } as WorkshopTavernPlanTargetPackageV2;
}

function removalTargetPackages(
  input: TavernRemovalPlanInput,
  sourcePackages: readonly WorkshopTavernPlanSourcePackageV2[],
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
  evidenceKeys: Set<string>,
): readonly WorkshopTavernPlanTargetPackageV2[] {
  const installed = input.snapshot.tavern?.installation?.packages ?? [];
  const installedById = new Map(installed.map((pkg) => (
    [pkg.packageId, pkg] as const
  )));
  const installedIds = new Set(installedById.keys());
  const removals = new Set(input.removePackageIds);
  if (
    removals.size === 0
    || removals.size !== input.removePackageIds.length
    || [...removals].some((packageId) => !installedIds.has(packageId))
    || sourcePackages.some((pkg) => !installedIds.has(pkg.release.packageId))
  ) {
    throw new WorkshopTavernApplyPlanFailure('removal-target-not-ledger-bound', {
      cause: new TypeError('Workshop Tavern removal target is not ledger-bound'),
    });
  }
  const sourceByPackageId = new Map<
    string,
    WorkshopTavernPlanSourcePackageV2[]
  >();
  for (const source of sourcePackages) {
    const candidates = sourceByPackageId.get(source.release.packageId) ?? [];
    candidates.push(source);
    sourceByPackageId.set(source.release.packageId, candidates);
  }
  return Object.freeze(installed
    .filter(({ packageId }) => !removals.has(packageId))
    .map((installedPackage) => {
      const candidates = sourceByPackageId.get(installedPackage.packageId) ?? [];
      const source = candidates[0];
      // The captured source may cover only part of the ledger; the host
      // accepts that subset with the same containment rule.
      if (
        candidates.length > 1
        || (source !== undefined && (
          !isWorkshopTavernPlanReleaseExactV1(installedPackage, source.release)
          || !isWorkshopTavernEntryInventoryContainedV1(
            source.entries,
            installedPackage.entries,
          )
        ))
      ) {
        return packageRejection(
          'retained-package-source-mismatch',
          'Workshop Tavern retained package source is not exact',
          installedPackage.packageId,
        );
      }
      // Keeping current content without signed evidence needs the complete
      // ledger inventory; otherwise restore the missing entries from evidence.
      if (
        source === undefined
        || !isWorkshopTavernEntryInventoryExactV1(
          source.entries,
          installedPackage.entries,
        )
      ) {
        const hydrated = input.evidenceClosure?.releases.find(({ packageId, version }) => (
          packageId === installedPackage.packageId && version === installedPackage.version
        ));
        if (hydrated?.availability !== 'available'
          || !installedReleaseInventoryMatchesDocument(installedPackage, hydrated.document)) {
          return packageRejection(
            'retained-package-evidence-unavailable',
            'Workshop Tavern retained package recovery evidence is unavailable',
            installedPackage.packageId,
          );
        }
        const release = {
          packageId: installedPackage.packageId,
          version: installedPackage.version,
          artifactSha256: installedPackage.artifactSha256,
          releaseDocumentSha256: installedPackage.releaseDocumentSha256,
        };
        requireAvailableEvidenceRelease(input, release);
        const recognized = exactRecognizedRelease(input, release);
        const content = recognized === null ? undefined : createLocalPreviewPackageContentStateV1({
          snapshot: input.snapshot,
          recognition: recognized,
          release: hydrated,
        });
        const enabledByEntryId = new Map(source?.entries.map(({ entryId, enabled }) => [entryId, enabled]));
        return createTargetPackage(input, {
          id: installedPackage.packageId,
          version: installedPackage.version,
          artifactSha256: installedPackage.artifactSha256,
          availability: hydrated.availability,
          installationOwnership: installedPackage.installationOwnership,
          entries: installedPackage.entries.map(({ entryId }) => ({
            entryId,
            enabled: enabledByEntryId.get(entryId) ?? hydrated.document.entries[entryId]!.defaultEnabled,
          })),
        }, content, installedRegexIds, evidenceKeys);
      }
      return {
        release: source.release,
        installationOwnership: installedPackage.installationOwnership,
        contentVersion: source.contentVersion,
        entries: source.entries.map((entry) => ({
          ...entry,
          body: { mode: 'preserve-current' as const },
        })),
      } as WorkshopTavernPlanTargetPackageV2;
    }));
}

function sourceCardRegexState(
  change: CardRegexChange,
): WorkshopTavernCardRegexStateV1 {
  return {
    sourceId: change.sourceId,
    entryId: change.sourceEntryId,
    componentId: change.implementation?.sourceComponentId ?? null,
    sourceIdentity: change.sourceIdentity,
    ...change.initial,
  };
}

function targetCardRegexState(
  change: CardRegexChange,
): WorkshopTavernCardRegexStateV1 {
  return {
    sourceId: change.sourceId,
    entryId: change.targetEntryId,
    componentId: change.implementation?.targetComponentId ?? null,
    sourceIdentity: change.sourceIdentity,
    ...change.target,
  };
}

/**
 * Creates the logical source/target plan and selects its signed evidence.
 * Preflight can validate the plan and its transfer budget without copying bytes.
 */
export function createWorkshopTavernApplyPlanDraft(
  input: TavernPlanInput,
): TavernLogicalApplyPlan {
  if (
    input.snapshot.format !== 'workshop-tavern-snapshot'
    || input.snapshot.tavern?.snapshotId !== input.snapshotId
  ) {
    return planFailure('card-recognition-invalid');
  }
  if (
    input.mode === 'proposal'
    && input.binding.status !== 'exact'
  ) {
    return planFailure('card-recognition-invalid');
  }
  if (
    input.mode === 'proposal'
    && input.proposal.resolution.status !== 'resolved'
    && input.proposal.resolution.status !== 'unchecked'
  ) {
    return planFailure('proposal-plan-invalid');
  }

  const installedRegexIds = withPlanFailureReason(
    'card-recognition-invalid',
    () => currentRegexIds(input),
  );
  const evidenceKeys = new Set<string>();
  const sourcePackages = withPlanFailureReason(
    'package-plan-invalid',
    () => createSourcePackages(input, evidenceKeys),
  );
  const targetPackages = withPlanFailureReason(
    'package-plan-invalid',
    () => input.mode === 'proposal'
      ? input.proposal.packages.map((proposed) => createTargetPackage(
          input,
          proposed,
          input.packageContent.get(localPreviewPackageContentKeyV1(
            proposed.id,
            proposed.version ?? '',
          )),
          installedRegexIds,
          evidenceKeys,
        ))
      : removalTargetPackages(input, sourcePackages, installedRegexIds, evidenceKeys),
  );

  const sourceSelection = capturedComponentSelection(input.snapshot);
  const cardChanges = input.mode === 'proposal'
    ? createBuiltinCardChanges(input, installedRegexIds)
    : Object.freeze({
        builtinRegexChanges: Object.freeze([]),
        builtinScriptChanges: Object.freeze([]),
        primarySwitches: Object.freeze([]),
      });
  const targetSelection = input.mode === 'proposal'
    ? {
        coreVersion: input.binding.coreVersion,
        cardManifestHash: input.binding.cardManifestHash,
        selectedComponentIds: input.proposal.components
          .filter(({ implementation, required }) => (
            implementation == null && !required
          ))
          .map(({ id }) => id)
          .sort(),
      }
    : sourceSelection;

  const releaseByKey = new Map<string, WorkshopTavernPlanReleaseV1>();
  for (const pkg of [...sourcePackages, ...targetPackages]) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      pkg.release.packageId,
      pkg.release.version,
    );
    const prior = releaseByKey.get(key);
    if (
      prior !== undefined
      && workshopTavernPlanReleaseKeyV1(prior)
        !== workshopTavernPlanReleaseKeyV1(pkg.release)
    ) {
      return packageRejection(
        'release-identity-conflict',
        'Workshop Tavern source and target release identities conflict',
        pkg.release.packageId,
      );
    }
    releaseByKey.set(key, pkg.release);
  }
  const documents = hydratedReleaseLookup(input.evidenceClosure);
  const releaseDocuments: Array<TavernLogicalApplyPlan['releaseDocuments'][number]> = [];
  for (const key of [...evidenceKeys].sort()) {
    const release = releaseByKey.get(key);
    const hydrated = documents.get(key);
    if (release === undefined || hydrated === undefined) {
      const evidence = workshopTavernUnavailableInputEvidence(input.snapshot, [
        'hydrated-release-document',
      ]);
      throw new WorkshopTavernApplyPlanFailure('release-document-unavailable', {
        cause: new TypeError('Workshop Tavern evidence ReleaseDocument is unavailable'),
        ...(release === undefined
          ? {}
          : { subject: { packageId: release.packageId, entryId: null } }),
        ...(evidence === undefined ? {} : { evidence }),
      });
    }
    releaseDocuments.push({
      release: requireAvailableEvidenceRelease(input, release),
      hydrated,
    });
  }

  const plan = withPlanFailureReason('plan-contract-invalid', () => (
    workshopTavernApplyPlanSchemaV2.parse({
      kind: 'source-target',
      snapshotId: input.snapshotId,
      registry: {
        trustDomain: input.descriptor.trustDomain,
        generation: input.descriptor.generation,
        indexSha256: input.descriptor.indexSha256,
      },
      evidence: releaseDocuments.map(({ release }) => release),
      source: {
        componentSelection: sourceSelection,
        packages: sourcePackages,
        ...(cardChanges.builtinScriptChanges.length ? { cardScripts: cardChanges.builtinScriptChanges.map((change) => ({ sourceId: change.sourceId, enabled: change.initialEnabled })) } : {}),
        cardRegexes: cardChanges.builtinRegexChanges.map(
          sourceCardRegexState,
        ),
        primaryWorldbooks: cardChanges.primarySwitches.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.initialEnabled,
        })),
      },
      target: {
        componentSelection: targetSelection,
        packages: targetPackages,
        ...(cardChanges.builtinScriptChanges.length ? { cardScripts: cardChanges.builtinScriptChanges.map((change) => ({ sourceId: change.sourceId, enabled: change.targetEnabled })) } : {}),
        cardRegexes: cardChanges.builtinRegexChanges.map(
          targetCardRegexState,
        ),
        primaryWorldbooks: cardChanges.primarySwitches.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.targetEnabled,
        })),
      },
    })
  ));

  withPlanFailureReason('plan-contract-invalid', () => {
    let releaseDocumentBytes = 0;
    for (const { hydrated } of releaseDocuments) {
      const size = hydrated.canonicalByteLength;
      if (!Number.isSafeInteger(size) || size <= 0 || size > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) {
        throw new TypeError('Expected bounded ReleaseDocument bytes');
      }
      releaseDocumentBytes += size;
    }
    assertRegistryPreviewClosureBudgetUsageV1({
      releases: releaseDocuments.length,
      entries: 0,
      releaseDocumentBytes,
    });
  });
  return { plan, releaseDocuments };
}

const applyPlanResponseFieldsSchema = workshopTavernApplyPlanWorkerResponseSchemaV1.omit({ plan: true });

/** Each response owns its buffers so a transfer cannot detach cached evidence. */
export function createWorkshopTavernApplyPlanResponse(
  request: Pick<WorkshopTavernApplyPlanWorkerResponseV1, 'requestId' | 'sessionRevision'>,
  draft: TavernLogicalApplyPlan,
): WorkshopTavernApplyPlanWorkerResponseV1 {
  const releaseDocuments = draft.releaseDocuments.map(({ release, hydrated }) => ({
    release,
    bytes: hydrated.canonicalBytes,
  }));
  return {
    ...withPlanFailureReason('plan-contract-invalid', () => applyPlanResponseFieldsSchema.parse({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'apply-plan',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      releaseDocuments,
    })),
    plan: draft.plan,
  };
}
