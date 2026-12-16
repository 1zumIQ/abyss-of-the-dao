import {
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type {
  WorkshopDymodVerifiedRegistryRelease,
  WorkshopDymodVerifiedReleaseMaterial,
  WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import type { WorkshopTavernInstallationLedger } from '../domain';
import { matchesWorkshopTavernRegistryReleaseV1 } from '@daoyuan/rules/tavern-apply';

import {
  inspectWorkshopTavernEntryIdentity,
  workshopTavernWorldbookName,
  type WorkshopTavernHostWorldbookEntry,
} from '../domain';

import {
  differingRegexFields,
  observedRegexEvidence,
  targetMaterializationFailure,
  isControlEntry,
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
  capturedScriptIdCounts,
  capturedTopLevelScripts,
  findWorldbook,
  managedIdentityForWorldbookEntry,
  managedIdentityForRegex,
  managedIdentityForScript,
  type CaptureRecord,
} from './inventory';
import {
  tavernRuntimeEntryKind,
  type SourceMaterialization,
  type TargetMaterialization,
  type VerifiedEvidence,
} from './kinds';

export function assertPlanClosure(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
): void {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
}

/** Index each captured physical entry once; null preserves ambiguous matches. */
function indexManagedSourceEntries(capture: CaptureRecord) {
  const worldbooks = new Map<string, WorkshopTavernHostWorldbookEntry | null>();
  const regexes = new Map<string, WorkshopTavernObservedRegexV1 | null>();
  const scripts = new Map<string, WorkshopTavernObservedScriptV1 | null>();
  const { managedWorldbook: managed, inventory } = capture;
  if (managed && inventory) {
    const scriptIdCounts = capturedScriptIdCounts(capture.state);
    for (const script of capturedTopLevelScripts(capture.state)) {
      const identity = managedIdentityForScript(script, inventory, scriptIdCounts);
      if (!identity) continue;
      const key = entryKey(identity.packageId, identity.entryId);
      scripts.set(key, scripts.has(key) ? null : script);
    }
    const worldbook = findWorldbook(capture.state, managed.name);
    for (const entry of worldbook?.entries ?? []) {
      if (isControlEntry(entry)) continue;
      const identity = managedIdentityForWorldbookEntry(entry, inventory);
      if (!identity) continue;
      const key = entryKey(identity.packageId, identity.entryId);
      worldbooks.set(key, worldbooks.has(key) ? null : entry);
    }
    for (const regex of capture.state.regexes) {
      const identity = managedIdentityForRegex(regex, inventory);
      if (!identity) continue;
      const key = entryKey(identity.packageId, identity.entryId);
      regexes.set(key, regexes.has(key) ? null : regex);
    }
  }
  return { worldbooks, regexes, scripts };
}

export function verifiedEvidenceLookup(
  plan: WorkshopTavernApplyPlan,
  verification: WorkshopDymodVerifiedTransport,
): ReadonlyMap<string, VerifiedEvidence> {
  if (!canonicalJsonEquals(plan.registry, verification.registry.identity)) {
    throw new TypeError('Verified Registry identity does not match the plan');
  }
  const releases = new Map<string, WorkshopDymodVerifiedRegistryRelease>();
  for (const release of verification.registry.releases) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      release.packageId,
      release.version,
    );
    if (releases.has(key)) {
      throw new TypeError('Verified Registry release is duplicated');
    }
    releases.set(key, release);
  }
  const materials = new Map<string, WorkshopDymodVerifiedReleaseMaterial>();
  for (const material of verification.materials) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      material.release.packageId,
      material.release.version,
    );
    if (materials.has(key)) {
      throw new TypeError('Verified release material is duplicated');
    }
    materials.set(key, material);
  }
  if (
    releases.size !== plan.evidence.length
    || materials.size !== plan.evidence.length
  ) {
    throw new TypeError('Verified evidence closure is not exact');
  }

  const result = new Map<string, VerifiedEvidence>();
  for (const evidence of plan.evidence) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      evidence.packageId,
      evidence.version,
    );
    const release = releases.get(key);
    const material = materials.get(key);
    if (
      release === undefined
      || material === undefined
      || !canonicalJsonEquals(release, evidence)
      || !canonicalJsonEquals(material.release, release)
      || material.package.id !== release.packageId
      || material.package.version !== release.version
    ) {
      throw new TypeError('Verified evidence does not match the plan');
    }
    result.set(workshopTavernPlanReleaseKeyV1({
      packageId: release.packageId,
      version: release.version,
      artifactSha256: release.artifact.sha256,
      releaseDocumentSha256: release.releaseDocumentSha256,
    }), { release, material });
  }
  return result;
}

type PlanPatch = WorkshopTavernApplyPlan['target']['packages'][number]['patches'][number];

function patchKey(patch: Readonly<{ entryId: string; kind: string; target: Readonly<{ packageId: string; entryId: string }> }>): string {
  return `${patch.entryId}\u0000${patch.kind}\u0000${patch.target.packageId}\u0000${patch.target.entryId}`;
}

/** Whether two declaration lists name the same patches, in any order. */
function samePatches(
  left: readonly Parameters<typeof patchKey>[0][],
  right: readonly Parameters<typeof patchKey>[0][],
): boolean {
  const keys = new Set(left.map(patchKey));
  return keys.size === left.length && right.length === left.length && right.every((patch) => keys.has(patchKey(patch)));
}

/** The patches the captured Ledger records for one installed release. */
function ledgerPatches(
  ledger: WorkshopTavernInstallationLedger | undefined,
  release: Readonly<{ packageId: string; version: string }>,
): readonly PlanPatch[] {
  return (ledger?.replacements ?? []).flatMap(({ target, kind, declarations }) => declarations
    .filter(({ packageId, version }) => packageId === release.packageId && version === release.version)
    .map(({ entryId }) => ({ entryId, kind, target })));
}

/**
 * The plan's source replacements are exactly the captured Ledger's: the
 * provider sets every target has, in their recorded merge order.
 */
function assertSourceReplacements(capture: CaptureRecord, plan: WorkshopTavernApplyPlan): void {
  const recorded = (capture.managedWorldbook?.ledger.replacements ?? [])
    .map(({ target, kind, ownerVersion, declarations }) => ({ target, kind, ownerVersion, declarations }));
  const key = ({ target }: Readonly<{ target: Readonly<{ packageId: string; entryId: string }> }>) => (
    `${target.packageId}\u0000${target.entryId}`
  );
  const sort = <Item extends Parameters<typeof key>[0]>(items: readonly Item[]) => [...items]
    .sort((left, right) => (key(left) < key(right) ? -1 : key(left) > key(right) ? 1 : 0));
  if (!canonicalJsonEquals(sort(recorded), sort(plan.source.replacements))) {
    throw new TypeError('Plan source replacements do not match the captured ledger');
  }
  // A package with only patches has no physical entry to prove it present.
  const sourceReleases = new Set(plan.source.packages.map(({ release }) => `${release.packageId}\u0000${release.version}`));
  if (recorded.some(({ declarations }) => declarations.some(({ packageId, version }) => (
    !sourceReleases.has(`${packageId}\u0000${version}`)
  )))) {
    throw new TypeError('Plan source omits an installed replacement provider');
  }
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
  evidence: ReadonlyMap<string, VerifiedEvidence>,
): MaterializedApplySource {
  assertSourceReplacements(capture, plan);
  const currentPackages = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [pkg.packageId, pkg])
      ?? [],
  );
  if (
    currentPackages.size
      !== (capture.managedWorldbook?.ledger.packages.length ?? 0)
  ) {
    throw new TypeError('Installed package inventory is ambiguous');
  }

  const managedEntries = indexManagedSourceEntries(capture);
  const managedWorldbookEntries = capture.managedWorldbook === null
    ? []
    : findWorldbook(capture.state, capture.managedWorldbook.name)?.entries ?? [];
  const selectedReleaseKeys = new Set<string>();
  const packages: MaterializedApplySource['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: MaterializedSourceRegexEntry[] = [];
  const scripts: MaterializedSourceScriptEntry[] = [];
  const claimedWorldbookEntries = new Set<string>();
  const claimedRegexIds = new Set<string>();
  const claimedScriptIds = new Set<string>();
  const context: SourceMaterialization = {
    capture,
    evidence,
    managedEntries,
    managedWorldbookEntries,
    worldbookEntries,
    regexes,
    scripts,
    claimedWorldbookEntries,
    claimedRegexIds,
    claimedScriptIds,
  };

  for (const pkg of plan.source.packages) {
    const selectedReleaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    if (selectedReleaseKeys.has(selectedReleaseKey)) {
      throw new TypeError('Plan source release inventory is duplicated');
    }
    selectedReleaseKeys.add(selectedReleaseKey);
    const installed = currentPackages.get(pkg.release.packageId);
    if (isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)) {
      // The source describes captured physical entries, so it may be a subset
      // of the ledger after a partial apply or local deletion. The coverage
      // scan below rejects a source that omits a present managed entry.
      if (
        !isWorkshopTavernEntryInventoryContainedV1(pkg.entries, installed.entries)
        || !samePatches(pkg.patches, ledgerPatches(capture.managedWorldbook?.ledger, pkg.release))
      ) {
        throw new TypeError('Plan source does not match the captured ledger');
      }
      for (const entry of pkg.entries) {
        tavernRuntimeEntryKind(entry.kind).ledgerSource(context, {
          pkg,
          installed,
          selectedReleaseKey,
          entry,
          identity: planIdentity(pkg.release, entry),
        });
      }
      const installedEntries = new Map(installed.entries.map((entry) => (
        [entry.entryId, entry] as const
      )));
      packages.push({
        ...installed,
        entries: pkg.entries.map((entry) => installedEntries.get(entry.entryId)!),
      });
      continue;
    }

    const verified = evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release));
    if (
      verified === undefined
      // Matching content never proves that a provider is installed: only a Ledger does.
      || pkg.patches.length > 0
      || !matchesWorkshopTavernRegistryReleaseV1(pkg.release, verified.release)
      || !isWorkshopTavernEntryInventoryContainedV1(
        pkg.entries,
        verified.material.entries,
      )
    ) {
      targetMaterializationFailure(
        'regexes',
        'source-marker-package-unverified',
        'Plan source marker package is not exactly verified',
        { packageId: pkg.release.packageId },
      );
    }
    const materialEntries = new Map(verified.material.entries.map((entry) => (
      [entry.entryId, entry] as const
    )));
    const inventory: MaterializedApplySource[
      'packages'
    ][number]['entries'][number][] = [];
    for (const entry of pkg.entries) {
      const signed = materialEntries.get(entry.entryId);
      const kind = tavernRuntimeEntryKind(entry.kind);
      // A script carries no marker, so only a Ledger can place one in the source.
      if (
        kind.markerSource === undefined
        || (signed !== undefined && tavernRuntimeEntryKind(signed.kind).markerSource === undefined)
      ) {
        targetMaterializationFailure(
          'character-scripts',
          'source-script-ledger-mismatch',
          'Plan source script has no captured ledger',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      if (signed?.kind !== entry.kind) {
        targetMaterializationFailure(
          kind.scope,
          'source-marker-kind-mismatch',
          'Plan source marker entry has the wrong signed kind',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      inventory.push(kind.markerSource(context, {
        pkg,
        verified,
        entry,
        signed,
        identity: planIdentity(pkg.release, entry),
      }));
    }
    packages.push({
      packageId: pkg.release.packageId,
      displayName: verified.material.package.displayName,
      installationOwnership: 'manual',
      version: pkg.release.version,
      artifactSha256: pkg.release.artifactSha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: inventory,
    });
  }

  if (capture.state.regexes.some((regex) => (
    (parseWorkshopManagedEntryMarkerV1(regex.scriptName) !== null
      || (capture.inventory !== null && managedIdentityForRegex(regex, capture.inventory) !== null))
    && !claimedRegexIds.has(regex.id)
  ))) {
    targetMaterializationFailure(
      'regexes',
      'source-marker-regex-uncovered',
      'Plan source does not cover every Workshop marker Regex',
    );
  }
  assertWorldbookSourceCoverage(capture, plan.target.packages, worldbookEntries);
  if ([...managedEntries.scripts.values()].some((script) => (
    script !== null && !claimedScriptIds.has(script.id)
  ))) {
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
  evidence: ReadonlyMap<string, VerifiedEvidence>,
  createRegexId: () => string,
  createScriptId: () => string,
  replacements: Readonly<{
    packageTargets: ReadonlyMap<string, PackageTargetReplacement>;
    records: WorkshopTavernInstallationLedger['replacements'];
  }> = { packageTargets: new Map(), records: [] },
): MaterializedApplyTarget {
  const sourcePackages = new Map(source.packages.map((pkg) => (
    [workshopTavernPlanReleaseKeyV1({
      packageId: pkg.packageId,
      version: pkg.version,
      artifactSha256: pkg.artifactSha256,
      releaseDocumentSha256: pkg.releaseDocumentSha256,
    }), pkg] as const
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
  const usedUids = new Set(existingWorldbook?.entries.map(({ uid }) => uid) ?? []);
  const occupiedRegexIds = new Set([
    ...capture.state.regexes.map(({ id }) => id),
    ...capture.characterRegexCapture.unusableItems.flatMap(({ id }) => typeof id === 'string' ? [id] : []),
  ]);
  const sourceScripts = new Map(source.scripts.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const occupiedScriptIds = new Set([
    ...capturedScriptIdCounts(capture.state).keys(),
    ...(capture.characterScriptCapture?.hostScriptIds ?? []),
  ]);
  const ledgerPackages = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [pkg.packageId, pkg])
      ?? [],
  );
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
    usedUids,
    occupiedRegexIds,
    occupiedScriptIds,
    createRegexId,
    createScriptId,
    replacements: replacements.packageTargets,
    worldbookEntries,
    regexes,
    scripts,
  };

  for (const pkg of plan.target.packages) {
    const releaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    const sourcePackage = sourcePackages.get(releaseKey);
    const verified = evidence.get(releaseKey);
    const material = verified?.material;
    const packageDisplayName = material?.package.displayName
      ?? sourcePackage?.displayName;
    if (packageDisplayName === undefined) {
      throw new TypeError('Target package display name is unavailable');
    }
    if (
      verified !== undefined
      && (
        !matchesWorkshopTavernRegistryReleaseV1(pkg.release, verified.release)
        || !isWorkshopTavernEntryInventoryExactV1(
          verified.material.entries,
          pkg.entries,
        )
        || !samePatches(verified.material.replacements, pkg.patches)
      )
    ) {
      throw new TypeError('Verified target release does not match the plan');
    }
    if (verified === undefined) {
      // Without signed material the captured ledger is the only inventory
      // authority for this release, so keeping current content needs its
      // complete, ordered inventory. Workshop omits evidence only then.
      const installed = ledgerPackages.get(pkg.release.packageId);
      if (
        !isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)
        || !isWorkshopTavernEntryInventoryExactV1(pkg.entries, installed.entries)
        || !samePatches(pkg.patches, ledgerPatches(capture.managedWorldbook?.ledger, pkg.release))
      ) {
        throw new TypeError('Unverified target does not match the captured ledger');
      }
    }
    if (pkg.entries.some(({ body }) => body.mode === 'restore-signed')) {
      if (material === undefined) {
        throw new TypeError('Signed target body is unavailable');
      }
    }
    if (
      sourcePackage === undefined
      && pkg.entries.some(({ body }) => body.mode === 'preserve-current')
    ) {
      throw new TypeError('Preserved target release is absent from source');
    }
    const sourceInventory = new Map(sourcePackage?.entries.map((entry) => (
      [entry.entryId, entry] as const
    )) ?? []);
    const materialEntries = new Map(material?.entries.map((entry) => (
      [entry.entryId, entry] as const
    )) ?? []);
    const inventory: MaterializedApplyTarget[
      'packages'
    ][number]['entries'][number][] = [];

    for (const entry of pkg.entries) {
      const signed = materialEntries.get(entry.entryId);
      inventory.push(tavernRuntimeEntryKind(entry.kind).target(context, {
        pkg,
        material,
        packageDisplayName,
        entry,
        identity: planIdentity(pkg.release, entry),
        sourceKey: entryKey(pkg.release.packageId, entry.entryId),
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
    const collisions = capture.state.regexes.filter((candidate) => (
      candidate.id === target.regex.id
    ));
    if (
      collisions.length !== (target.expected === null ? 0 : 1)
      || (
        target.expected !== null
        && !canonicalJsonEquals(collisions[0], target.expected)
      )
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
          ...(collisions.length === 1 && target.expected !== null
            ? { differingFields: differingRegexFields(collisions[0]!, target.expected) }
            : {}),
        },
      );
    }
  }

  return Object.freeze({
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    packages,
    replacements: replacements.records,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    scripts: Object.freeze(scripts),
  });
}
