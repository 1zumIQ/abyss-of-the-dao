import {
  formatWorkshopManagedEntryMarkerV1,
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { ImageV2 } from '@daoyuan/catalog/images';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import type {
  WorkshopDymodVerifiedRegistryRelease,
  WorkshopDymodVerifiedReleaseEntry,
  WorkshopDymodVerifiedReleaseMaterial,
  WorkshopDymodVerifiedTransport,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';

import {
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  formatWorkshopTavernWorldbookEntryName,
  inspectWorkshopTavernEntryIdentity,
  workshopTavernWorldbookName,
  workshopTavernEntryIdentityCodec,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';

import {
  targetMaterializationFailure,
  isControlEntry,
  entryKey,
  type PlanEntryIdentity,
  type ResolvedWorldbookEntry,
  type ResolvedRegexEntry,
  type MaterializedSourceRegexEntry,
  type MaterializedApplySource,
  type MaterializedApplyTarget,
} from './support';
import {
  findWorldbook,
  managedIdentityForWorldbookEntry,
  managedIdentityForRegex,
  type CaptureRecord,
} from './inventory';

function assertWritableWorldbookTarget(
  entry: WorkshopTavernHostWorldbookEntry,
): void {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  if (!workshopTavernWorldbookEntrySchemaV2.safeParse(projection).success) {
    targetMaterializationFailure(
      'worldbook',
      'target-worldbook-entry-not-writable',
      'Target Worldbook entry cannot be written exactly',
    );
  }
}

export function assertPlanClosure(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
): void {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
}

/** Index each captured physical entry once; null preserves ambiguous matches. */
function indexManagedSourceEntries(capture: CaptureRecord) {
  const worldbooks = new Map<string, WorkshopTavernHostWorldbookEntry | null>();
  const regexes = new Map<string, WorkshopTavernObservedRegexV1 | null>();
  const { managedWorldbook: managed, inventory } = capture;
  if (managed && inventory) {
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
  return { worldbooks, regexes };
}

function exactReusableEntityMetadata(
  entry: WorkshopTavernInstallationLedger['packages'][number]['entries'][number],
): entry is Extract<typeof entry, { kind: 'worldbook' | 'character' }>
    & Readonly<{ displayName: string; images: readonly ImageV2[] }> {
  return entry.kind !== 'regex'
    && entry.displayName !== null
    && entry.images !== null;
}

function allocateManagedRegexId(
  preferredId: string,
  occupiedIds: Set<string>,
  createRegexId: () => string,
): string {
  if (!occupiedIds.has(preferredId)) {
    occupiedIds.add(preferredId);
    return preferredId;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = createRegexId();
    if (!occupiedIds.has(candidate)) {
      occupiedIds.add(candidate);
      return candidate;
    }
  }
  return targetMaterializationFailure(
    'regexes',
    'regex-id-allocation-exhausted',
    'Managed Regex identity allocation is exhausted',
  );
}

function matchesSignedMarkerRegex(
  candidate: WorkshopTavernObservedRegexV1,
  marker: string,
  signed: Extract<WorkshopDymodVerifiedReleaseEntry, { kind: 'regex' }>,
): boolean {
  return canonicalJsonEquals(
    candidate,
    workshopTavernObservedRegexSchemaV1.parse({
      ...projectWorkshopDymodRegexToTavernV2(
        signed.content,
        marker,
        candidate.id,
        candidate.enabled,
      ),
    }),
  );
}

/**
 * Regex writes precede the Ledger write, so an interrupted apply can leave a
 * Ledger entry's recorded Regex absent while a replacement carries the entry's
 * exact marker under another ID. Like any orphan marker Regex, it stands in
 * for the entry only when it is unique, unowned and exactly signed.
 */
function unrecordedLedgerRegex(
  capture: CaptureRecord,
  release: WorkshopTavernPlanReleaseV1,
  entryId: string,
  verified: VerifiedEvidence | undefined,
): WorkshopTavernObservedRegexV1 | null {
  const inventory = capture.inventory;
  const recorded = inventory?.entries.get(entryKey(release.packageId, entryId));
  const signed = verified?.material.entries.find(
    (candidate) => candidate.entryId === entryId,
  );
  if (
    inventory === null
    || recorded?.kind !== 'regex'
    || capture.state.regexes.some(({ id }) => id === recorded.regexId)
    || verified === undefined
    || !planReleaseMatchesVerified(release, verified.release)
    || signed?.kind !== 'regex'
  ) {
    return null;
  }
  const marker = formatWorkshopManagedEntryMarkerV1({
    title: verified.material.package.displayName,
    packageType: verified.material.package.type,
    packageId: release.packageId,
    version: release.version,
    artifactSha256Prefix: release.artifactSha256.slice(0, 16),
    entryId,
  });
  const matches = capture.state.regexes.filter(
    ({ scriptName }) => scriptName === marker,
  );
  const candidate = matches.length === 1 ? matches[0]! : null;
  return candidate !== null
    && !inventory.regexesById.has(candidate.id)
    && matchesSignedMarkerRegex(candidate, marker, signed)
    ? candidate
    : null;
}

function planReleaseMatchesVerified(
  planRelease: WorkshopTavernPlanReleaseV1,
  verifiedRelease: WorkshopDymodVerifiedRegistryRelease,
): boolean {
  return planRelease.packageId === verifiedRelease.packageId
    && planRelease.version === verifiedRelease.version
    && planRelease.artifactSha256 === verifiedRelease.artifact.sha256
    && planRelease.releaseDocumentSha256
      === verifiedRelease.releaseDocumentSha256;
}

type VerifiedEvidence = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  material: WorkshopDymodVerifiedReleaseMaterial;
}>;

export function verifiedEvidenceLookup(
  plan: WorkshopTavernApplyPlanV1,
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

function componentSelectionIdentity(
  selection: WorkshopTavernApplyPlanV1['source']['componentSelection'],
) {
  return selection === null
    ? null
    : {
        coreVersion: selection.coreVersion,
        selectedComponentIds: [...selection.selectedComponentIds],
      };
}

function planIdentity(
  release: WorkshopTavernPlanReleaseV1,
  entry: Readonly<{
    entryId: string;
    kind: 'worldbook' | 'character' | 'regex';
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
  plan: WorkshopTavernApplyPlanV1,
  evidence: ReadonlyMap<string, VerifiedEvidence>,
): MaterializedApplySource {
  if (!canonicalJsonEquals(
    componentSelectionIdentity(capture.managedWorldbook?.componentSelection ?? null),
    componentSelectionIdentity(plan.source.componentSelection),
  )) {
    throw new TypeError('Plan source component selection is stale');
  }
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
  const selectedReleaseKeys = new Set<string>();
  const packages: MaterializedApplySource['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: MaterializedSourceRegexEntry[] = [];
  const claimedWorldbookEntries = new Set<string>();
  const claimedRegexIds = new Set<string>();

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
      ) {
        throw new TypeError('Plan source does not match the captured ledger');
      }
      for (const entry of pkg.entries) {
        const identity = planIdentity(pkg.release, entry);
        if (entry.kind === 'regex') {
          const recorded = managedEntries.regexes.get(
            entryKey(pkg.release.packageId, entry.entryId),
          );
          const regex = recorded === undefined
            ? unrecordedLedgerRegex(
                capture,
                pkg.release,
                entry.entryId,
                evidence.get(selectedReleaseKey),
              )
            : recorded;
          if (regex === null && recorded === undefined) {
            targetMaterializationFailure(
              'regexes',
              'source-regex-ledger-id-absent',
              'Plan source Regex is absent at its captured ledger ID',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
          }
          if (
            regex === null
            || regex.enabled !== entry.enabled
            || claimedRegexIds.has(regex.id)
          ) {
            targetMaterializationFailure(
              'regexes',
              'source-regex-ledger-mismatch',
              'Plan source Regex does not match the captured ledger',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
          }
          claimedRegexIds.add(regex.id);
          regexes.push({ identity: { ...identity, kind: 'regex' }, regex });
          continue;
        }
        const current = managedEntries.worldbooks.get(
          entryKey(pkg.release.packageId, entry.entryId),
        ) ?? null;
        if (current === null || current.enabled !== entry.enabled) {
          targetMaterializationFailure(
            'worldbook',
            'source-worldbook-ledger-mismatch',
            'Plan source Worldbook does not match the captured ledger',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        const physicalKey = `${capture.managedWorldbook!.name}\u0000${current.uid}`;
        if (claimedWorldbookEntries.has(physicalKey)) {
          throw new TypeError('Plan source Worldbook identity is duplicated');
        }
        claimedWorldbookEntries.add(physicalKey);
        worldbookEntries.push({ identity, entry: current });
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
      || !planReleaseMatchesVerified(pkg.release, verified.release)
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
      const marker = formatWorkshopManagedEntryMarkerV1({
        title: verified.material.package.displayName,
        packageType: verified.material.package.type,
        packageId: pkg.release.packageId,
        version: pkg.release.version,
        artifactSha256Prefix: pkg.release.artifactSha256.slice(0, 16),
        entryId: entry.entryId,
      });
      if (entry.kind === 'regex' && signed?.kind === 'regex') {
        const matches = capture.state.regexes.filter(
          ({ scriptName }) => scriptName === marker,
        );
        const current = matches[0];
        if (
          matches.length !== 1
          || current === undefined
          || current.enabled !== entry.enabled
          || claimedRegexIds.has(current.id)
          || !matchesSignedMarkerRegex(current, marker, signed)
        ) {
          targetMaterializationFailure(
            'regexes',
            'source-marker-regex-mismatch',
            'Plan source marker Regex is not exact',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        claimedRegexIds.add(current.id);
        regexes.push({
          identity: { ...planIdentity(pkg.release, entry), kind: 'regex' },
          regex: current,
        });
        inventory.push({
          entryId: entry.entryId,
          kind: 'regex',
          regexId: current.id,
        });
        continue;
      }
      if (entry.kind === 'regex' || signed?.kind !== entry.kind) {
        targetMaterializationFailure(
          entry.kind === 'regex' ? 'regexes' : 'worldbook',
          'source-marker-kind-mismatch',
          'Plan source marker entry has the wrong signed kind',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      const managedName = capture.managedWorldbook?.name;
      const matches = managedName === undefined
        ? []
        : findWorldbook(capture.state, managedName)?.entries.filter(
            (candidate) => candidate.name === marker,
          ) ?? [];
      const current = matches[0];
      const physicalKey = current === undefined
        ? ''
        : `${managedName}\u0000${current.uid}`;
      const projected = projectWorkshopDymodWorldbookToTavernV2(
        signed.content.worldbook,
        marker,
        entry.enabled,
      );
      const legacyProjection =
        projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
          signed.content.worldbook,
          marker,
          entry.enabled,
        );
      const expected = current === undefined
        ? null
        : {
            ...projected,
            uid: current.uid,
          };
      const legacyExpected = current === undefined || legacyProjection === null
        ? null
        : { ...legacyProjection, uid: current.uid };
      if (
        matches.length !== 1
        || current === undefined
        || claimedWorldbookEntries.has(physicalKey)
        || (
          !canonicalJsonEquals(current, expected)
          && (
            legacyExpected === null
            || !canonicalJsonEquals(current, legacyExpected)
          )
        )
      ) {
        targetMaterializationFailure(
          'worldbook',
          'source-marker-worldbook-mismatch',
          'Plan source marker Worldbook is not exact',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      claimedWorldbookEntries.add(physicalKey);
      worldbookEntries.push({ identity: planIdentity(pkg.release, entry), entry: current });
      inventory.push({
        entryId: entry.entryId,
        kind: entry.kind,
        displayName: signed.content.displayName,
        images: signed.content.images,
      });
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
  for (const worldbook of capture.state.worldbooks) {
    for (const entry of worldbook.entries) {
      if (
        (inspectWorkshopTavernEntryIdentity(entry).status !== 'missing'
          || parseWorkshopManagedEntryMarkerV1(entry.name) !== null)
        && !claimedWorldbookEntries.has(`${worldbook.name}\u0000${entry.uid}`)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'source-marker-worldbook-uncovered',
          'Plan source does not cover every Workshop marker Worldbook entry',
        );
      }
    }
  }

  return Object.freeze({
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
  });
}

export function materializeApplyTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
  source: MaterializedApplySource,
  evidence: ReadonlyMap<string, VerifiedEvidence>,
  createRegexId: () => string,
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
  const occupiedRegexIds = new Set(capture.state.regexes.map(({ id }) => id));
  const ledgerPackages = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [pkg.packageId, pkg])
      ?? [],
  );
  const packages: MaterializedApplyTarget['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: ResolvedRegexEntry[] = [];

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
        !planReleaseMatchesVerified(pkg.release, verified.release)
        || !isWorkshopTavernEntryInventoryExactV1(
          verified.material.entries,
          pkg.entries,
        )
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
      const identity = planIdentity(pkg.release, entry);
      const sourceKey = entryKey(pkg.release.packageId, entry.entryId);
      const sourceInventoryEntry = sourceInventory.get(entry.entryId);
      const signed = materialEntries.get(entry.entryId);
      const marker = material === undefined || entry.kind !== 'regex'
        ? null
        : formatWorkshopManagedEntryMarkerV1({
            title: material.package.displayName,
            packageType: material.package.type,
            packageId: pkg.release.packageId,
            version: pkg.release.version,
            artifactSha256Prefix: pkg.release.artifactSha256.slice(0, 16),
            entryId: entry.entryId,
          });

      if (entry.kind === 'regex') {
        const current = sourceRegexes.get(sourceKey)?.regex ?? null;
        const recorded = capture.inventory?.entries.get(sourceKey);
        const recordedRegexId = recorded?.kind === 'regex'
          && capture.inventory?.regexesById.get(recorded.regexId) === recorded
          ? recorded.regexId
          : null;
        if (
          entry.body.mode === 'preserve-current'
          && (current === null || sourceInventoryEntry?.kind !== 'regex')
        ) {
          targetMaterializationFailure(
            'regexes',
            'preserved-regex-unavailable',
            'Preserved target Regex is unavailable from source',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        if (
          entry.body.mode === 'preserve-current'
          && recordedRegexId !== null
          && current?.id !== recordedRegexId
          && isWorkshopTavernPlanReleaseExactV1(
            ledgerPackages.get(pkg.release.packageId),
            pkg.release,
          )
        ) {
          targetMaterializationFailure(
            'regexes',
            'preserved-regex-ledger-mismatch',
            'Preserved target Regex is not the captured ledger Regex',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        if (signed !== undefined && signed.kind !== 'regex') {
          throw new TypeError('Verified target Regex has the wrong kind');
        }
        // Reuse the absent ledger ID first, so an interrupted restore leaves
        // the Regex where the old Ledger already points.
        const regexId = current?.id ?? (signed?.kind === 'regex'
          ? allocateManagedRegexId(
              recordedRegexId !== null && !occupiedRegexIds.has(recordedRegexId)
                ? recordedRegexId
                : signed.content.id,
              occupiedRegexIds,
              createRegexId,
            )
          : targetMaterializationFailure(
              'regexes',
              'target-regex-id-unavailable',
              'Target Regex identity is unavailable',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            ));
        const target = entry.body.mode === 'preserve-current'
          ? workshopTavernObservedRegexSchemaV1.parse({
              ...current!,
              enabled: entry.enabled,
            })
          : signed?.kind === 'regex'
            ? workshopTavernObservedRegexSchemaV1.parse({
                ...projectWorkshopDymodRegexToTavernV2(
                  signed.content,
                  marker!,
                  regexId,
                  entry.enabled,
                ),
              })
            : targetMaterializationFailure(
                'regexes',
                'signed-regex-body-unavailable',
                'Signed target Regex body is unavailable',
                { packageId: pkg.release.packageId, entryId: entry.entryId },
              );
        const mutation: ResolvedRegexEntry['mutation'] =
          entry.body.mode === 'restore-signed'
            ? 'content-restoring-signed'
            : current?.scriptName !== target.scriptName
              ? 'content-preserving-unknown'
              : current?.enabled !== target.enabled
                ? 'enabled'
                : 'none';
        regexes.push({
          identity: { ...identity, kind: 'regex' },
          expected: current,
          regex: target,
          mutation,
        });
        inventory.push({
          entryId: entry.entryId,
          kind: 'regex',
          regexId,
        });
        continue;
      }

      const current = sourceWorldbooks.get(sourceKey)?.entry ?? null;
      if (
        entry.body.mode === 'preserve-current'
        && (current === null || sourceInventoryEntry?.kind !== entry.kind)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'preserved-worldbook-unavailable',
          'Preserved target Worldbook is unavailable from source',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      if (signed !== undefined && signed.kind !== entry.kind) {
        throw new TypeError('Verified target Worldbook has the wrong kind');
      }
      const reusableMetadata = sourceInventoryEntry !== undefined
        && exactReusableEntityMetadata(sourceInventoryEntry)
        ? sourceInventoryEntry
        : null;
      if (signed === undefined && reusableMetadata === null) {
        throw new TypeError('Reusable target entity metadata is unavailable');
      }
      const displayName = signed !== undefined
        ? signed.content.displayName
        : reusableMetadata!.displayName;
      const images = (signed !== undefined
        ? signed.content.images
        : reusableMetadata!.images).map((image) => ({
          ...image,
          tags: [...image.tags],
        }));
      const uid = current?.uid ?? nextFreeUid(usedUids);
      const entryIdentity = workshopTavernEntryIdentityCodec.encode({
        ...identity,
        kind: entry.kind,
      });
      const name = formatWorkshopTavernWorldbookEntryName(
        entryIdentity.data,
        packageDisplayName,
        displayName,
      );
      const target = entry.body.mode === 'preserve-current'
        ? {
            ...current!,
            name,
            uid,
            enabled: entry.enabled,
          }
        : signed !== undefined
          ? {
              ...projectWorkshopDymodWorldbookToTavernV2(
                signed.content.worldbook,
                name,
                entry.enabled,
              ),
              uid,
            }
          : targetMaterializationFailure(
              'worldbook',
              'signed-worldbook-body-unavailable',
              'Signed target Worldbook body is unavailable',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
      const managedTarget = {
        ...target,
        extra: {
          ...target.extra,
          [WORKSHOP_TAVERN_ENTRY_EXTRA_KEY]: entryIdentity,
        },
      };
      assertWritableWorldbookTarget(managedTarget);
      worldbookEntries.push({ identity, entry: managedTarget });
      inventory.push({
        entryId: entry.entryId,
        kind: entry.kind,
        displayName,
        images,
      });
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
      );
    }
  }

  return Object.freeze({
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
  });
}

export function nextFreeUid(used: Set<number>): number {
  for (let uid = 0; uid <= 1_000_000; uid += 1) {
    if (!used.has(uid)) {
      used.add(uid);
      return uid;
    }
  }
  return targetMaterializationFailure(
    'worldbook',
    'worldbook-uid-exhausted',
    'Managed Worldbook has no available entry UID',
  );
}
