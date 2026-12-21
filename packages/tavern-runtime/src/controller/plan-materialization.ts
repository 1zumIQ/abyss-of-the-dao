import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { injectionForCard, injectionId } from '@daoyuan/content/workshop-identity';
import {
  selectWorkshopTavernInventoryEntries,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernVerificationPlan,
  workshopTavernEvidenceReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';
import { findReplacementMismatch } from '@daoyuan/domain/entry-patch';
import { isWorkshopEntityEntryKind, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type {
  WorkshopDymodVerifiedReleaseMaterial,
  WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import type { WorkshopTavernInstallationLedger } from '../domain';

import {
  inspectWorkshopTavernEntryIdentity,
  workshopTavernWorldbookName,
} from '../domain';

import {
  nextFreeUid,
  differingRegexFields,
  observedRegexEvidence,
  targetMaterializationFailure,
  entryKey,
  type PlanEntryIdentity,
  type ResolvedWorldbookEntry,
  type ResolvedRegexEntry,
  type ResolvedScriptEntry,
  type PackageTargetReplacement,
  type MaterializedSourceRegexEntry,
  type MaterializedSourceScriptEntry,
  type MaterializedApplySource,
  type MaterializedApplyTarget,
} from './support';
import {
  findWorldbook,
  type CaptureRecord,
} from './inventory';
import {
  replacementFailure,
  tavernRuntimeEntryKind,
  type SourceMaterialization,
  type TargetMaterialization,
} from './kinds';

export function planForVerification(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
): WorkshopTavernApplyPlan {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
  if (!canonicalJsonEquals(builtinMembership(prepared.managedWorldbook?.ledger), builtinMembership(plan.source))) {
    throw new TypeError('Plan source does not match installed built-in DLCs');
  }
  return workshopTavernVerificationPlan(plan, prepared.inventory?.releases, registeredCardByName(prepared.state.cardName)?.coreVersion);
}

/** Built-in DLC membership, its automatic members and the card it was recorded on, as the Ledger keeps them. */
export function builtinMembership(
  value: Pick<WorkshopTavernApplyPlan['source'], 'installedBuiltinDlcs' | 'automaticBuiltinDlcs' | 'coreVersion'> | undefined,
) {
  return value?.installedBuiltinDlcs ? {
    installedBuiltinDlcs: value.installedBuiltinDlcs,
    ...(value.automaticBuiltinDlcs?.length && { automaticBuiltinDlcs: value.automaticBuiltinDlcs }),
    ...(value.coreVersion && { coreVersion: value.coreVersion }),
  } : null;
}

export type VerifiedEvidence = ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial>;

/** The transport verifier bound each material to the plan, including both hashes and entry order. */
export function verifiedEvidenceLookup(verification: WorkshopDymodVerifiedTransport): VerifiedEvidence {
  return new Map(verification.materials.map(material => [
    workshopTavernEvidenceReleaseKeyV1(material.release), material,
  ]));
}

/** Compare unique targets by identity, preserving the signed declaration order within each. */
function assertSourceReplacements(capture: CaptureRecord, plan: WorkshopTavernApplyPlan) {
  const recorded = capture.managedWorldbook?.ledger.replacements ?? [];
  const mismatch = findReplacementMismatch(recorded, plan.source.replacements);
  if (mismatch) {
    return replacementFailure('replacement-content-mismatch', 'Plan source replacements do not match the captured ledger',
      mismatch.target, { contributors: mismatch.declarations });
  }
  const providers = new Set<string>();
  if (!recorded.length) return providers;
  const releases = new Set(plan.source.packages.map(({ release }) =>
    workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version)));
  for (const { target, ownerVersion, declarations } of recorded) {
    for (const { packageId, version } of declarations) {
      const key = workshopTavernReleaseCoordinateKeyV1(packageId, version);
      // Built-in injection was generated for the card the record was made on.
      if (packageId === injectionId && plan.source.installedBuiltinDlcs?.includes(packageId)
        && version === ownerVersion && injectionForCard(version) && !releases.has(key)) continue;
      if (!releases.has(key)) {
        return replacementFailure('replacement-content-mismatch', 'Plan source omits an installed replacement provider',
          target, { contributors: declarations });
      }
      providers.add(key);
    }
  }
  return providers;
}

function planIdentity(
  release: WorkshopTavernPlanReleaseV1,
  entry: Readonly<{
    entryId: string;
    kind: PlanEntryIdentity['kind'];
  }>,
): PlanEntryIdentity {
  return {
    packageId: release.packageId,
    version: release.version,
    artifactSha256: release.artifactSha256,
    entryId: entry.entryId,
    kind: entry.kind,
  };
}

export function materializeApplySource(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
  evidence: VerifiedEvidence,
  removalSources?: VerifiedEvidence,
): MaterializedApplySource {
  const providers = assertSourceReplacements(capture, plan);
  const currentPackages = capture.inventory?.releases;
  const packages: MaterializedApplySource['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: MaterializedSourceRegexEntry[] = [];
  const scripts: MaterializedSourceScriptEntry[] = [];
  const claimedWorldbookEntries = new Set<string>();
  const claimedRegexIds = new Set<string>();
  const claimedScriptIds = new Set<string>();
  const context: SourceMaterialization = {
    capture,
    markers: capture.locators.markers,
    worldbookEntries,
    regexes,
    scripts,
    claimedWorldbookEntries,
    claimedRegexIds,
    claimedScriptIds,
  };

  for (const pkg of plan.source.packages) {
    const releaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    const material = evidence.get(releaseKey) ?? removalSources?.get(releaseKey);
    // A source may cover only some signed entries after a partial installation.
    const signedEntries = material && workshopEntriesById(material.entries);
    const installed = currentPackages?.get(pkg.release.packageId);
    if (isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)) {
      // The source describes captured physical entries, so it may be a subset
      // of the ledger after a partial apply or local deletion. The coverage
      // scan below rejects a source that omits a present managed entry.
      const entries = selectWorkshopTavernInventoryEntries(pkg.entries, installed.entries);
      if (!entries) throw new TypeError('Plan source does not match the captured ledger');
      for (const [index, entry] of pkg.entries.entries()) {
        tavernRuntimeEntryKind(entry.kind).ledgerSource(context, {
          pkg,
          recorded: entries[index]!,
          material,
          signed: signedEntries?.get(entry.entryId),
          entry,
          identity: planIdentity(pkg.release, entry),
        });
      }
      packages.push({ ...installed, entries });
      continue;
    }

    // Matching content never proves that a provider is installed: only a Ledger does.
    if (!material || !signedEntries || providers.has(workshopTavernReleaseCoordinateKeyV1(pkg.release.packageId, pkg.release.version))) {
      targetMaterializationFailure(
        'regexes',
        'source-marker-package-unverified',
        'Plan source marker package is not exactly verified',
        { packageId: pkg.release.packageId },
      );
    }
    const inventory: MaterializedApplySource[
      'packages'
    ][number]['entries'][number][] = [];
    for (const entry of pkg.entries) {
      const signed = signedEntries.get(entry.entryId)!;
      const kind = tavernRuntimeEntryKind(entry.kind);
      // A script carries no marker, so only a Ledger can place one in the source.
      if (kind.markerSource === undefined) {
        targetMaterializationFailure(
          'character-scripts',
          'source-script-ledger-mismatch',
          'Plan source script has no captured ledger',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      inventory.push(kind.markerSource(context, {
        pkg,
        material,
        entry,
        signed,
        identity: planIdentity(pkg.release, entry),
      }));
    }
    packages.push({
      packageId: pkg.release.packageId,
      displayName: material.package.displayName,
      installationOwnership: 'manual',
      version: pkg.release.version,
      artifactSha256: pkg.release.artifactSha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: inventory,
    });
  }

  if (capture.locators.workshopRegexes.some(regex => !claimedRegexIds.has(regex.id))) {
    targetMaterializationFailure(
      'regexes',
      'source-marker-regex-uncovered',
      'Plan source does not cover every Workshop marker Regex',
    );
  }
  assertWorldbookSourceCoverage(capture, plan.target.packages, worldbookEntries);
  if (claimedScriptIds.size !== (capture.inventory?.managedScripts.size ?? 0)) {
    targetMaterializationFailure(
      'character-scripts',
      'source-script-uncovered',
      'Plan source does not cover every managed script',
    );
  }

  return Object.freeze({
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    scripts: Object.freeze(scripts),
  });
}

export function assertWorldbookSourceCoverage(
  capture: CaptureRecord,
  targetPackages: WorkshopTavernApplyPlan['target']['packages'],
  worldbookEntries: readonly ResolvedWorldbookEntry[],
): void {
  // Identity metadata proves an installed entry only in the managed Worldbook,
  // the only place a Ledger or marker source can claim one. SillyTavern's
  // entry copy and move keep every field, so a user's copy of an installed
  // entry in their own Worldbook carries the metadata as well; no plan can
  // claim it, Workshop never writes it, and it stays the user's content. A
  // marker name elsewhere is still a source the plan must account for.
  // The exception is an entry the target creates in the managed Worldbook
  // because the source has none there, as after a move: installing it next to
  // the user's copy would leave two active copies.
  const sourceWorldbookKeys = new Set(worldbookEntries.map(({ identity }) => (
    entryKey(identity.packageId, identity.entryId)
  )));
  const createdWorldbookKeys = new Set(targetPackages.flatMap((pkg) => pkg.entries
    .filter(({ kind }) => isWorkshopEntityEntryKind(kind))
    .map(({ entryId }) => entryKey(pkg.release.packageId, entryId))
    .filter((key) => !sourceWorldbookKeys.has(key))));
  const managedName = capture.managedWorldbook?.name;
  const claimedUids = new Set(worldbookEntries.map(({ entry }) => entry.uid));
  for (const worldbook of capture.state.worldbooks) {
    const inManagedWorldbook = worldbook.name === managedName;
    for (const entry of worldbook.entries) {
      if (inManagedWorldbook && claimedUids.has(entry.uid)) continue;
      const metadata = inspectWorkshopTavernEntryIdentity(entry);
      const marker = parseWorkshopManagedEntryMarkerV1(entry.name);
      const createdByTarget = metadata.status === 'valid'
        && createdWorldbookKeys.has(entryKey(metadata.identity.packageId, metadata.identity.entryId));
      if (
        marker === null
        && (metadata.status === 'missing' || (!inManagedWorldbook && !createdByTarget))
      ) continue;
      const subject = metadata.status === 'valid'
        ? { packageId: metadata.identity.packageId, entryId: metadata.identity.entryId }
        : metadata.status === 'missing' && marker !== null
          ? { packageId: marker.packageId, entryId: marker.entryId }
          : undefined;
      targetMaterializationFailure(
        'worldbook',
        'source-marker-worldbook-uncovered',
        'Plan source does not cover every Workshop marker Worldbook entry',
        subject,
        {
          kind: 'worldbook-marker',
          worldbook: inManagedWorldbook ? 'managed' : 'other',
          marker: metadata.status === 'missing' ? 'name' : metadata.status === 'valid' ? 'identity' : 'invalid-identity',
        },
      );
    }
  }
}

export function materializeApplyTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
  source: MaterializedApplySource,
  evidence: VerifiedEvidence,
  createRegexId: () => string,
  createScriptId: () => string,
  replacements: Readonly<{
    packageTargets: ReadonlyMap<string, PackageTargetReplacement>;
    records: WorkshopTavernInstallationLedger['replacements'];
  }>,
): MaterializedApplyTarget {
  const sourcePackages = new Map(source.packages.map((pkg) => (
    [workshopTavernPlanReleaseKeyV1(pkg), pkg] as const
  )));
  const sourceWorldbooks = new Map(source.worldbookEntries.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const sourceRegexes = new Map(source.regexes.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const existingWorldbook = capture.managedWorldbook
    ? findWorldbook(capture.state, capture.managedWorldbook.name)
    : undefined;
  let nextUid = 0;
  const usedUids = new Set(existingWorldbook?.entries.map(({ uid }) => uid) ?? []);
  const occupiedRegexIds = new Set([
    ...capture.characterRegexCapture.byId.keys(),
    ...capture.characterRegexCapture.unusableItems.flatMap(({ id }) => typeof id === 'string' ? [id] : []),
  ]);
  const sourceScripts = new Map(source.scripts.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const occupiedScriptIds = new Set([
    ...capture.locators.scripts.counts.keys(),
    ...(capture.characterScriptCapture?.hostScriptIds ?? []),
  ]);
  const ledgerPackages: TargetMaterialization['ledgerPackages'] = capture.inventory?.releases ?? new Map();
  const packages: MaterializedApplyTarget['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: ResolvedRegexEntry[] = [];
  const scripts: ResolvedScriptEntry[] = [];
  const context: TargetMaterialization = {
    capture,
    sourceWorldbooks,
    sourceRegexes,
    sourceScripts,
    ledgerPackages,
    allocateUid() {
      const uid = nextFreeUid(usedUids, nextUid);
      nextUid = uid + 1;
      return uid;
    },
    occupiedRegexIds,
    occupiedScriptIds,
    createRegexId,
    createScriptId,
    worldbookEntries,
    regexes,
    scripts,
  };

  for (const pkg of plan.target.packages) {
    const releaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    const sourcePackage = sourcePackages.get(releaseKey);
    const material = evidence.get(releaseKey);
    const packageDisplayName = material?.package.displayName
      ?? sourcePackage?.displayName;
    if (packageDisplayName === undefined) {
      throw new TypeError('Target package display name is unavailable');
    }
    if (material === undefined) {
      // Without signed material the captured ledger is the only inventory
      // authority for this release, so keeping current content needs its
      // complete, ordered inventory. Workshop omits evidence only then.
      const installed = ledgerPackages.get(pkg.release.packageId);
      if (
        !isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)
        || !isWorkshopTavernEntryInventoryExactV1(pkg.entries, installed.entries)
        // Every target provider needs signed evidence. An unverified retained
        // release cannot silently drop its recorded declarations.
        || plan.source.replacements.some(item => item.declarations.some(d => d.packageId === pkg.release.packageId))
      ) {
        throw new TypeError('Unverified target does not match the captured ledger');
      }
    }
    const sourceInventory = new Map(sourcePackage?.entries.map((entry) => (
      [entry.entryId, entry] as const
    )) ?? []);
    const inventory: MaterializedApplyTarget[
      'packages'
    ][number]['entries'][number][] = [];

    // The verifier checked signed target order. For preservation the Ledger check above did so.
    for (const [index, entry] of pkg.entries.entries()) {
      if (!material && entry.body.mode === 'restore-signed') throw new TypeError('Signed target body is unavailable');
      if (!sourcePackage && entry.body.mode === 'preserve-current') throw new TypeError('Preserved target release is absent from source');
      const signed = material?.entries[index];
      const sourceKey = entryKey(pkg.release.packageId, entry.entryId);
      inventory.push(tavernRuntimeEntryKind(entry.kind).target(context, {
        pkg,
        material,
        packageDisplayName,
        entry,
        identity: planIdentity(pkg.release, entry),
        sourceKey,
        replacement: replacements.packageTargets.get(sourceKey),
        sourceInventoryEntry: sourceInventory.get(entry.entryId),
        signed,
      }));
    }
    packages.push({
      packageId: pkg.release.packageId,
      displayName: packageDisplayName,
      installationOwnership: pkg.installationOwnership,
      version: pkg.release.version,
      artifactSha256: pkg.release.artifactSha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: inventory,
    });
  }

  const desiredRegexIds = new Set<string>();
  for (const target of regexes) {
    if (
      desiredRegexIds.has(target.regex.id)
    ) {
      targetMaterializationFailure(
        'regexes',
        'target-regex-id-duplicate',
        'Target Regex identity is duplicated',
        { packageId: target.identity.packageId, entryId: target.identity.entryId },
        {
          kind: 'regex-identity',
          check: 'unique-target-regex-id',
          scope: 'character',
          recordedRegexId: null,
          comparedRegexId: target.regex.id,
          ...observedRegexEvidence(capture.state.regexes, [target.regex.id]),
        },
      );
    }
    desiredRegexIds.add(target.regex.id);
    const match = capture.characterRegexCapture.byId.get(target.regex.id);
    const captured = match && match.regex;
    if (target.expected === null
      ? captured !== undefined
      : !captured || !canonicalJsonEquals(captured, target.expected)
    ) {
      targetMaterializationFailure(
        'regexes',
        'target-regex-local-collision',
        'Target Regex collides with local content',
        { packageId: target.identity.packageId, entryId: target.identity.entryId },
        {
          kind: 'regex-identity',
          check: 'target-regex-local-collision',
          scope: 'character',
          recordedRegexId: null,
          comparedRegexId: target.regex.id,
          ...observedRegexEvidence(capture.state.regexes, [target.regex.id]),
          // Which fields of the one occupant differ from the Regex the plan expected there.
          ...(captured && target.expected !== null
            ? { differingFields: differingRegexFields(captured, target.expected) }
            : {}),
        },
      );
    }
  }

  // Package-only recovery leaves the recorded native selection untouched.
  const membership = builtinMembership(plan.target.installedBuiltinDlcs ? plan.target : plan.source);
  return Object.freeze({
    ...membership,
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    packages,
    replacements: replacements.records,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    regexIds: desiredRegexIds,
    scripts: Object.freeze(scripts),
    scriptsById: new Map(scripts.map(({ script }) => [script.id, script])),
  });
}
