import {
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  workshopTavernApplyPlanSchemaV3,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernPlanSourcePackageV3,
  type WorkshopTavernPlanTargetPackageV3,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';
import {
  lowestWorkshopEntryContentVersion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  workshopReleaseInventoryEntryIds,
} from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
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
  type InstalledPackageRecognitionV1,
  type InstalledPackageReleaseRecognitionV1,
} from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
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
  localPreviewInstallableAddedEntryV1,
  type LocalPreviewInstallableAddedEntryV1,
} from '@daoyuan/previewer/domain/release-entries';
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
  planWorkshopPreviewReplacements,
  workshopPreviewLedgerReplacements,
  workshopPreviewProposalReplacementReleases,
  workshopPreviewReplacementContentKey,
  workshopPreviewRetainedReleases,
  type WorkshopPreviewPlannedReplacement,
  type WorkshopPreviewReplacementPlanInput,
} from './runtime-replacements';
import {
  workshopTavernApplyPlanWorkerResponseSchema,
  type WorkshopTavernApplyPlanWorkerResponse,
} from './tavern-apply-protocol';

type TavernPlanBaseInput = Readonly<{
  snapshotId: string;
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: RegistryIndex;
  snapshot: LocalSnapshotV1;
  recognition: InstalledPackageRecognitionV1;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  /**
   * The card as owner of built-in targets, the targets to restore and the
   * expected-content hashes the Worker derived after the last commit. Null
   * when nothing was derived; a plan that lists a replacement then fails.
   */
  replacements?: WorkshopPreviewReplacementPlanInput | null;
}>;

type WorkshopTavernApplySourceInputV1 = Pick<
  TavernPlanBaseInput,
  'index' | 'snapshot' | 'recognition' | 'evidenceClosure'
> & Readonly<{ mode: 'proposal' | 'remove-packages' }>;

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
  plan: WorkshopTavernApplyPlanWorkerResponse['plan'];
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

/** A built-in Regex's native switch: its captured identity never changes. */
type CardRegexChange = Readonly<{
  sourceId: string;
  entryId: string;
  sourceIdentity: Readonly<{ id: string; scriptName: string }>;
  initialEnabled: boolean;
  targetEnabled: boolean;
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
  sourceFailure = false;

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
  phase?: 'source',
): Result {
  try {
    return create();
  } catch (error) {
    const failure = error instanceof WorkshopTavernApplyPlanFailure
      ? error
      : new WorkshopTavernApplyPlanFailure(reason, { cause: error });
    if (phase === 'source') failure.sourceFailure = true;
    throw failure;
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

/**
 * The signed inventory order of the physical entries the host installs: a
 * release's additions. Entries of other kinds never reach a plan, and a
 * replacement owns no physical entry; an ordered ID the document lacks keeps
 * an undefined definition so the caller rejects it.
 */
function installableInventory(
  document: ReleaseDocument,
): readonly (readonly [string, LocalPreviewInstallableAddedEntryV1 | undefined])[] {
  return workshopReleaseInventoryEntryIds(document.ordering).flatMap((
    entryId,
  ): (readonly [string, LocalPreviewInstallableAddedEntryV1 | undefined])[] => {
    const definition = document.entries[entryId];
    if (definition === undefined) return [[entryId, undefined]];
    const added = localPreviewInstallableAddedEntryV1(definition);
    return added === undefined ? [] : [[entryId, added]];
  });
}

type PlanPatch = WorkshopTavernPlanTargetPackageV3['patches'][number];

function patchOrder(left: PlanPatch, right: PlanPatch): number {
  return compareUtf16CodeUnits(left.entryId, right.entryId);
}

/** The replacements a signed release declares, by binary entry ID. */
function signedPatches(document: ReleaseDocument): readonly PlanPatch[] {
  return Object.entries(document.entries).flatMap(([entryId, entry]) => (
    isWorkshopReplacementEntry(entry)
      ? [{
          entryId,
          kind: entry.type,
          target: { packageId: entry.target.packageId, entryId: entry.target.entryId },
        } as PlanPatch]
      : []
  )).sort(patchOrder);
}

/**
 * The replacements the captured Ledger records for one installed release.
 * Only the Ledger proves an installed provider: content that matches a
 * patched body never does.
 */
function ledgerPatches(
  snapshot: LocalSnapshotV1,
  release: Readonly<{ packageId: string; version: string }>,
): readonly PlanPatch[] {
  return workshopPreviewLedgerReplacements(snapshot).flatMap(({ target, kind, declarations }) => (
    declarations
      .filter(({ packageId, version }) => packageId === release.packageId && version === release.version)
      .map(({ entryId }) => ({
        entryId,
        kind,
        target: { packageId: target.packageId, entryId: target.entryId },
      }) as PlanPatch)
  )).sort(patchOrder);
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
    const definition = localPreviewInstallableAddedEntryV1(document.entries[entry.entryId]);
    if (
      definition === undefined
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

/**
 * The native switches of built-in entries the proposal changes. The card is
 * one core: a built-in entry only flips its switch here, and every content
 * change to it is an in-place replacement.
 */
function createBuiltinCardChanges(
  input: TavernProposalPlanInput,
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
): Readonly<{
  builtinRegexChanges: readonly CardRegexChange[];
  builtinScriptChanges: readonly { sourceId: string; initialEnabled: boolean; targetEnabled: boolean }[];
  primarySwitches: readonly PrimaryWorldbookChange[];
}> {
  if (input.binding.status !== 'exact' || input.proposal.core === null) {
    return planFailure('card-recognition-invalid');
  }
  const tavern = input.snapshot.tavern;
  const definitions = new Map(input.binding.manifest.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const bindings = new Map(input.binding.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const installedPhysicalRegexIds = new Set(
    [...installedRegexIds.values()].map(({ regexId }) => regexId),
  );
  const builtinRegexChanges: CardRegexChange[] = [];
  const builtinScriptChanges: { sourceId: string; initialEnabled: boolean; targetEnabled: boolean }[] = [];
  const primarySwitches: PrimaryWorldbookChange[] = [];
  const sourceIds = new Set<string>();

  for (const proposed of input.proposal.core.entries) {
    const entryId = proposed.entryId;
    const binding = bindings.get(entryId);
    const targetEnabled = proposed.enabled;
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
    const definition = definitions.get(entryId);

    if (binding.kind === 'script') {
      const projection = input.snapshot.projection.scripts[binding.sourceIndex];
      const source = tavern?.scriptSources[binding.sourceIndex];
      if (!source || source.managed !== null || !projection
        || definition?.kind !== 'script' || projection.locator.sourceId !== definition.sourceBinding.sourceId
        || sourceIds.has(source.sourceId)) return planFailure('card-recognition-invalid');
      sourceIds.add(source.sourceId);
      builtinScriptChanges.push({ sourceId: source.sourceId, initialEnabled: binding.enabled, targetEnabled });
      continue;
    }

    if (binding.kind === 'regex') {
      const projection = input.snapshot.projection.regexes[binding.sourceIndex];
      const source = tavern?.regexSources[binding.sourceIndex];
      if (
        definition?.kind !== 'regex'
        || definition.sourceBinding.sourceType !== 'regex'
        || !projection?.locator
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
        entryId,
        sourceIdentity: {
          id: projection.locator.sourceId,
          scriptName: projection.locator.sourceName,
        },
        initialEnabled: binding.enabled,
        targetEnabled,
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

  return Object.freeze({
    builtinScriptChanges: Object.freeze(builtinScriptChanges),
    builtinRegexChanges: Object.freeze(builtinRegexChanges),
    primarySwitches: Object.freeze(primarySwitches),
  });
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
  entries: readonly Readonly<{ kind: WorkshopTavernPlanSourcePackageV3['entries'][number]['kind'] }>[],
  patches: readonly PlanPatch[] = [],
): WorkshopEntryContentVersion {
  return document?.contentVersion ?? lowestWorkshopEntryContentVersion([
    ...entries.map(({ kind }) => ({ type: kind })),
    ...patches.map(({ kind }) => ({ type: kind, operation: 'replace' as const })),
  ]);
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
  kind: WorkshopTavernPlanSourcePackageV3['entries'][number]['kind'],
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

export function createSourcePackages(
  input: WorkshopTavernApplySourceInputV1,
  evidenceKeys: Set<string>,
): readonly WorkshopTavernPlanSourcePackageV3[] {
  if (input.evidenceClosure === null && input.mode === 'proposal') {
    const evidence = workshopTavernUnavailableInputEvidence(input.snapshot, ['release-evidence-closure']);
    throw new WorkshopTavernApplyPlanFailure('source-evidence-unavailable', evidence === undefined ? undefined : { evidence });
  }
  const installation = input.snapshot.tavern?.installation;
  const installedByPackageId = installedPackageLookup(input.snapshot);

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
  const documents = hydratedReleaseLookup(input.evidenceClosure);
  const packages: WorkshopTavernPlanSourcePackageV3[] = [];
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
      kind: WorkshopTavernPlanSourcePackageV3['entries'][number]['kind'];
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
    // Only a Ledger-recorded release has installed patches.
    const patches = exactInstalled === undefined ? [] : ledgerPatches(input.snapshot, release);
    // The plan schema checks the kinds against the tag when the plan is built.
    packages.push({
      release,
      contentVersion: planPackageContentVersion(signedDocument, inventory, patches),
      entries: inventory.map(({ entryId, kind }) => ({
        entryId,
        kind,
        enabled: sourceEntryEnabled(input, recognized, entryId, kind),
      })),
      patches,
    } as WorkshopTavernPlanSourcePackageV3);
  }
  // A Ledger release that only patches other entries has no physical entry
  // to recognize; its recorded patches still describe the source.
  const sourcePackageIds = new Set(packages.map(({ release }) => release.packageId));
  for (const installed of installation?.packages ?? []) {
    if (sourcePackageIds.has(installed.packageId) || installed.entries.length > 0) continue;
    const release = {
      packageId: installed.packageId,
      version: installed.version,
      artifactSha256: installed.artifactSha256,
      releaseDocumentSha256: installed.releaseDocumentSha256,
    };
    const patches = ledgerPatches(input.snapshot, release);
    if (patches.length === 0) continue;
    packages.push({
      release,
      contentVersion: planPackageContentVersion(
        documents.get(workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version))?.document,
        [],
        patches,
      ),
      entries: [],
      patches,
    } as unknown as WorkshopTavernPlanSourcePackageV3);
  }
  return Object.freeze(packages);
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
): WorkshopTavernPlanTargetPackageV3 {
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

  const entries: WorkshopTavernPlanTargetPackageV3['entries'][number][] = [];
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
    patches: signedPatches(document),
  } as WorkshopTavernPlanTargetPackageV3;
}

function removalTargetPackages(
  input: TavernRemovalPlanInput,
  sourcePackages: readonly WorkshopTavernPlanSourcePackageV3[],
  installedRegexIds: ReadonlyMap<string, CurrentRegexId>,
  evidenceKeys: Set<string>,
): readonly WorkshopTavernPlanTargetPackageV3[] {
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
    WorkshopTavernPlanSourcePackageV3[]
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
            enabled: enabledByEntryId.get(entryId)
              ?? localPreviewInstallableAddedEntryV1(hydrated.document.entries[entryId])?.defaultEnabled
              ?? null,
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
        patches: source.patches,
      } as WorkshopTavernPlanTargetPackageV3;
    }));
}

type PlanReplacementLists = Readonly<{
  source: WorkshopTavernApplyPlanWorkerResponse['plan']['source']['replacements'];
  target: WorkshopTavernApplyPlanWorkerResponse['plan']['target']['replacements'];
  /** Releases whose evidence the host needs to re-derive the target side. */
  evidenceKeys: ReadonlySet<string>;
  /** Source providers whose evidence lets the host keep unchanged content, when available. */
  sourceEvidenceKeys: ReadonlySet<string>;
}>;

function replacementRejection(
  target: Readonly<{ packageId: string; entryId: string }> | null,
  message: string,
): never {
  throw new WorkshopTavernApplyPlanFailure('replacement-plan-invalid', {
    cause: new TypeError(message),
    ...(target === null ? {} : { subject: { packageId: target.packageId, entryId: target.entryId } }),
  });
}

/**
 * Keeps every patched entry in step with its final providers. The source is
 * what the captured Ledger records; the target lists each target with a
 * provider in the final configuration, each target that loses its last
 * provider while its owner stays, and each explicit restore, with the hash of
 * the expected content the host must derive identically before any write.
 * A target that cannot be merged, or whose original is unavailable, blocks
 * the plan.
 */
function createReplacementLists(
  input: TavernPlanInput,
  targetPackages: readonly WorkshopTavernPlanTargetPackageV3[],
): PlanReplacementLists {
  const records = workshopPreviewLedgerReplacements(input.snapshot);
  const releases = input.mode === 'proposal'
    ? workshopPreviewProposalReplacementReleases(input.proposal, input.evidenceClosure)
    : workshopPreviewRetainedReleases(input.snapshot, input.evidenceClosure, new Set(input.removePackageIds));
  const planned = planWorkshopPreviewReplacements({
    core: input.replacements?.core ?? null,
    source: records,
    releases,
    restores: input.mode === 'proposal' ? input.replacements?.restores ?? new Set() : new Set(),
  });
  if (planned.status === 'blocked') {
    return replacementRejection(planned.target, 'Workshop Tavern in-place replacement cannot be planned');
  }
  const hashes = input.replacements?.contentSha256 ?? new Map<string, string>();
  const targetVersions = new Map(targetPackages.map(({ release }) => [release.packageId, release.version] as const));
  const evidenceKeys = new Set<string>();
  const target = planned.replacements.map((replacement: WorkshopPreviewPlannedReplacement) => {
    const contentSha256 = hashes.get(workshopPreviewReplacementContentKey(replacement));
    if (contentSha256 === undefined) {
      return replacementRejection(replacement.target, 'Workshop Tavern replacement content is not verified');
    }
    for (const { packageId, version } of replacement.declarations) {
      evidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(packageId, version));
    }
    const ownerVersion = targetVersions.get(replacement.target.packageId);
    if (ownerVersion !== undefined) {
      evidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(replacement.target.packageId, ownerVersion));
    }
    return {
      target: { packageId: replacement.target.packageId, entryId: replacement.target.entryId },
      kind: replacement.kind,
      ownerVersion: replacement.ownerVersion,
      declarations: replacement.declarations.map(({ packageId, version, entryId }) => ({ packageId, version, entryId })),
      contentSha256,
      write: replacement.write,
    };
  });
  const installedVersions = new Map((input.snapshot.tavern?.installation?.packages ?? []).map(({ packageId, version }) => (
    [packageId, version] as const
  )));
  const sourceEvidenceKeys = new Set<string>();
  const source = records.map(({ target: entry, kind, ownerVersion: recordedOwnerVersion, declarations }) => {
    for (const { packageId, version } of declarations) {
      sourceEvidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(packageId, version));
    }
    const ownerVersion = installedVersions.get(entry.packageId);
    if (ownerVersion !== undefined) {
      sourceEvidenceKeys.add(workshopTavernReleaseCoordinateKeyV1(entry.packageId, ownerVersion));
    }
    return {
      target: { packageId: entry.packageId, entryId: entry.entryId },
      kind,
      // The owner version the Ledger records the content was computed from; the host
      // recomputes from the new original when the target's differs.
      ownerVersion: recordedOwnerVersion,
      declarations: declarations.map(({ packageId, version, entryId }) => ({ packageId, version, entryId })),
    };
  });
  return { source, target, evidenceKeys, sourceEvidenceKeys };
}

/** Whether a release can be named as evidence: available in the pinned Index, with its document hydrated. */
function isEvidenceReleaseAvailable(
  input: Pick<TavernPlanBaseInput, 'index'>,
  release: WorkshopTavernPlanReleaseV1,
  hydrated: HydratedReleaseDocumentV1 | undefined,
): boolean {
  if (hydrated === undefined) return false;
  try {
    requireAvailableEvidenceRelease(input, release);
    return true;
  } catch {
    return false;
  }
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
    'plan-contract-invalid',
    () => createSourcePackages(input, evidenceKeys),
    'source',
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

  const cardChanges = input.mode === 'proposal'
    ? createBuiltinCardChanges(input, installedRegexIds)
    : Object.freeze({
        builtinRegexChanges: Object.freeze([]),
        builtinScriptChanges: Object.freeze([]),
        primarySwitches: Object.freeze([]),
      });
  const replacements = createReplacementLists(input, targetPackages);
  for (const key of replacements.evidenceKeys) evidenceKeys.add(key);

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
  for (const key of replacements.sourceEvidenceKeys) {
    const release = releaseByKey.get(key);
    if (release !== undefined && isEvidenceReleaseAvailable(input, release, documents.get(key))) {
      evidenceKeys.add(key);
    }
  }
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
    workshopTavernApplyPlanSchemaV3.parse({
      kind: 'source-target',
      snapshotId: input.snapshotId,
      registry: {
        trustDomain: input.descriptor.trustDomain,
        generation: input.descriptor.generation,
        indexSha256: input.descriptor.indexSha256,
      },
      evidence: releaseDocuments.map(({ release }) => release),
      source: {
        packages: sourcePackages,
        cardRegexes: cardChanges.builtinRegexChanges.map((change) => ({
          sourceId: change.sourceId,
          entryId: change.entryId,
          sourceIdentity: change.sourceIdentity,
          enabled: change.initialEnabled,
        })),
        primaryWorldbooks: cardChanges.primarySwitches.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.initialEnabled,
        })),
        cardScripts: cardChanges.builtinScriptChanges.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.initialEnabled,
        })),
        replacements: replacements.source,
      },
      target: {
        packages: targetPackages,
        cardRegexes: cardChanges.builtinRegexChanges.map((change) => ({
          sourceId: change.sourceId,
          entryId: change.entryId,
          sourceIdentity: change.sourceIdentity,
          enabled: change.targetEnabled,
        })),
        primaryWorldbooks: cardChanges.primarySwitches.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.targetEnabled,
        })),
        cardScripts: cardChanges.builtinScriptChanges.map((change) => ({
          sourceId: change.sourceId,
          enabled: change.targetEnabled,
        })),
        replacements: replacements.target,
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

const applyPlanResponseFieldsSchema = workshopTavernApplyPlanWorkerResponseSchema.omit({ plan: true });

/** Each response owns its buffers so a transfer cannot detach cached evidence. */
export function createWorkshopTavernApplyPlanResponse(
  request: Pick<WorkshopTavernApplyPlanWorkerResponse, 'requestId' | 'sessionRevision'>,
  draft: TavernLogicalApplyPlan,
): WorkshopTavernApplyPlanWorkerResponse {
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
