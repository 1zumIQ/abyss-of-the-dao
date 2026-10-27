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
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import {
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { ImageV2 } from '@daoyuan/content/images';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import type {
  WorkshopDymodVerifiedRegistryRelease,
  WorkshopDymodVerifiedReleaseMaterial,
  WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import {
  matchesWorkshopTavernRegistryReleaseV1,
  preservesWorkshopTavernLedgerRegexV1,
  resolveWorkshopTavernMarkerSourceEntryV1,
  resolveWorkshopTavernUnrecordedLedgerRegexV1,
} from '@daoyuan/rules/tavern-apply';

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
  differingRegexFields,
  observedRegexEvidence,
  targetMaterializationFailure,
  isControlEntry,
  entryKey,
  type PlanEntryIdentity,
  type ResolvedWorldbookEntry,
  type ResolvedRegexEntry,
  type ResolvedScriptEntry,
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
  plan: WorkshopTavernApplyPlanV2,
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

/**
 * The target reuses Ledger metadata only when Workshop omitted signed
 * evidence, so this can check presence but not the signed values. Local
 * Preview omits that evidence only after installedReleaseMetadataIsReusable
 * (Workshop local-preview/worker/tavern-apply-plan.ts) proves the Ledger
 * metadata equals the signed ReleaseDocument; the two differ on purpose.
 */
function exactReusableEntityMetadata(
  entry: WorkshopTavernInstallationLedger['packages'][number]['entries'][number],
): entry is Extract<typeof entry, { kind: 'worldbook' | 'character' }>
    & Readonly<{ displayName: string; images: readonly ImageV2[] }> {
  return (entry.kind === 'worldbook' || entry.kind === 'character')
    && entry.displayName !== null
    && entry.images !== null;
}

/**
 * A new or restored script reuses the ID the Ledger last recorded for its
 * entry only while nothing occupies it, Helper's global and preset scripts
 * included: Helper rewrites a character ID that collides with them.
 */
function allocateManagedScriptId(
  recordedScriptId: string | null,
  occupiedIds: Set<string>,
  createScriptId: () => string,
): string {
  if (recordedScriptId !== null && !occupiedIds.has(recordedScriptId)) {
    occupiedIds.add(recordedScriptId);
    return recordedScriptId;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = createScriptId();
    if (!occupiedIds.has(candidate)) {
      occupiedIds.add(candidate);
      return candidate;
    }
  }
  return targetMaterializationFailure(
    'character-scripts',
    'script-id-allocation-exhausted',
    'Managed script identity allocation is exhausted',
  );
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

/**
 * Adapts the captured Ledger and the verified material to the shared
 * unrecorded Ledger Regex rule; any outcome but a stand-in is no Regex.
 */
function unrecordedLedgerRegex(
  capture: CaptureRecord,
  release: WorkshopTavernPlanReleaseV1,
  entryId: string,
  verified: VerifiedEvidence | undefined,
): WorkshopTavernObservedRegexV1 | null {
  const inventory = capture.inventory;
  const recorded = inventory?.entries.get(entryKey(release.packageId, entryId));
  if (inventory === null || recorded?.kind !== 'regex') return null;
  const result = resolveWorkshopTavernUnrecordedLedgerRegexV1({
    release,
    entryId,
    recordedRegexId: recorded.regexId,
    ledgerRegexIds: inventory.regexesById,
    observedRegexes: capture.state.regexes,
    signed: verified === undefined
      ? null
      : {
          release: {
            packageId: verified.release.packageId,
            version: verified.release.version,
            artifactSha256: verified.release.artifact.sha256,
            releaseDocumentSha256: verified.release.releaseDocumentSha256,
          },
          package: verified.material.package,
          entry: verified.material.entries.find(
            (candidate) => candidate.entryId === entryId,
          ),
        },
  });
  return result.status === 'stand-in' ? result.regex : null;
}

type VerifiedEvidence = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  material: WorkshopDymodVerifiedReleaseMaterial;
}>;

export function verifiedEvidenceLookup(
  plan: WorkshopTavernApplyPlanV2,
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
  selection: WorkshopTavernApplyPlanV2['source']['componentSelection'],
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
  plan: WorkshopTavernApplyPlanV2,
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
        if (entry.kind === 'script') {
          // Only the Ledger proves a script; an absent or ambiguous one is not
          // in the source, and a changed switch means the plan is stale.
          const script = managedEntries.scripts.get(
            entryKey(pkg.release.packageId, entry.entryId),
          ) ?? null;
          if (
            script === null
            || script.enabled !== entry.enabled
            || claimedScriptIds.has(script.id)
          ) {
            targetMaterializationFailure(
              'character-scripts',
              'source-script-ledger-mismatch',
              'Plan source script does not match the captured ledger',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
          }
          claimedScriptIds.add(script.id);
          scripts.push({ identity: { ...identity, kind: 'script' }, script });
          continue;
        }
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
          const ledgerEntry = installed.entries.find(({ entryId }) => entryId === entry.entryId);
          const recordedRegexId = ledgerEntry?.kind === 'regex' ? ledgerEntry.regexId : null;
          const sourceEvidence = (
            check: 'ledger-recorded-regex-id' | 'source-regex-switch' | 'source-regex-unclaimed',
          ) => ({
            kind: 'regex-identity' as const,
            check,
            scope: 'character' as const,
            recordedRegexId,
            comparedRegexId: regex?.id ?? null,
            ...observedRegexEvidence(capture.state.regexes, [recordedRegexId, regex?.id ?? null]),
            plannedEnabled: entry.enabled,
          });
          if (regex === null && recorded === undefined) {
            targetMaterializationFailure(
              'regexes',
              'source-regex-ledger-id-absent',
              'Plan source Regex is absent at its captured ledger ID',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
              sourceEvidence('ledger-recorded-regex-id'),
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
              sourceEvidence(regex !== null && claimedRegexIds.has(regex.id)
                ? 'source-regex-unclaimed'
                : regex === null ? 'ledger-recorded-regex-id' : 'source-regex-switch'),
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
      // A script carries no marker, so only a Ledger can place one in the source.
      if (signed?.kind === 'script' || entry.kind === 'script') {
        targetMaterializationFailure(
          'character-scripts',
          'source-script-ledger-mismatch',
          'Plan source script has no captured ledger',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      if (signed?.kind !== entry.kind) {
        targetMaterializationFailure(
          entry.kind === 'regex' ? 'regexes' : 'worldbook',
          'source-marker-kind-mismatch',
          'Plan source marker entry has the wrong signed kind',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      const result = resolveWorkshopTavernMarkerSourceEntryV1({
        release: pkg.release,
        package: verified.material.package,
        entryId: entry.entryId,
        signed,
        observedRegexes: capture.state.regexes,
        observedWorldbookEntries: managedWorldbookEntries,
      });
      if (signed.kind === 'regex') {
        const current = result.status === 'exact' && result.kind === 'regex'
          ? result.regex
          : undefined;
        if (
          current === undefined
          || current.enabled !== entry.enabled
          || claimedRegexIds.has(current.id)
        ) {
          targetMaterializationFailure(
            'regexes',
            'source-marker-regex-mismatch',
            'Plan source marker Regex is not exact',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
            {
              kind: 'regex-identity',
              check: current === undefined
                ? 'signed-marker-content'
                : claimedRegexIds.has(current.id) ? 'source-regex-unclaimed' : 'source-regex-switch',
              scope: 'character',
              recordedRegexId: null,
              comparedRegexId: current?.id ?? null,
              ...observedRegexEvidence(capture.state.regexes, [current?.id ?? null]),
              plannedEnabled: entry.enabled,
            },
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
      const current = result.status === 'exact' && result.kind === 'worldbook'
        ? result.entry
        : undefined;
      const physicalKey = current === undefined
        ? ''
        : `${capture.managedWorldbook?.name}\u0000${current.uid}`;
      if (
        current === undefined
        || current.enabled !== entry.enabled
        || claimedWorldbookEntries.has(physicalKey)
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
        kind: signed.kind,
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

export function materializeApplyTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV2,
  source: MaterializedApplySource,
  evidence: ReadonlyMap<string, VerifiedEvidence>,
  createRegexId: () => string,
  createScriptId: () => string,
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

      if (entry.kind === 'script') {
        if (capture.characterScriptCapture === null) {
          targetMaterializationFailure(
            'character-scripts',
            'target-scripts-not-writable',
            'Tavern Helper scripts cannot be installed by this host',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        // The same logical entry keeps its current host ID across versions.
        const current = sourceScripts.get(sourceKey)?.script ?? null;
        if (
          entry.body.mode === 'preserve-current'
          && (current === null || sourceInventoryEntry?.kind !== 'script')
        ) {
          targetMaterializationFailure(
            'character-scripts',
            'preserved-script-unavailable',
            'Preserved target script is unavailable from source',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        if (signed !== undefined && signed.kind !== 'script') {
          throw new TypeError('Verified target script has the wrong kind');
        }
        let target: WorkshopTavernObservedScriptV1;
        if (entry.body.mode === 'preserve-current') {
          // Same release: the current code, buttons and data stay as they are.
          target = { ...current!, enabled: entry.enabled };
        } else if (signed?.kind === 'script') {
          const recorded = capture.inventory?.entries.get(sourceKey);
          const scriptId = current?.id ?? allocateManagedScriptId(
            recorded?.kind === 'script' ? recorded.scriptId : null,
            occupiedScriptIds,
            createScriptId,
          );
          // Upgrade, downgrade and restore replace the whole body, data included.
          target = projectScriptEntryToObservedTavernHelperScriptV1(
            signed.content,
            scriptId,
            entry.enabled,
          );
        } else {
          target = targetMaterializationFailure(
            'character-scripts',
            'signed-script-body-unavailable',
            'Signed target script body is unavailable',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        scripts.push({
          identity: { ...identity, kind: 'script' },
          expected: current,
          script: target,
          mutation: entry.body.mode === 'restore-signed'
            ? 'content'
            : current?.enabled !== target.enabled ? 'enabled' : 'none',
        });
        inventory.push({
          entryId: entry.entryId,
          kind: 'script',
          scriptId: target.id,
        });
        continue;
      }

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
          && !preservesWorkshopTavernLedgerRegexV1({
            release: pkg.release,
            installed: ledgerPackages.get(pkg.release.packageId),
            recordedRegexId,
            currentRegexId: current?.id ?? null,
          })
        ) {
          targetMaterializationFailure(
            'regexes',
            'preserved-regex-ledger-mismatch',
            'Preserved target Regex is not the captured ledger Regex',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
            {
              kind: 'regex-identity',
              check: 'ledger-recorded-regex-id',
              scope: 'character',
              recordedRegexId,
              comparedRegexId: current?.id ?? null,
              ...observedRegexEvidence(capture.state.regexes, [recordedRegexId, current?.id ?? null]),
            },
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
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    scripts: Object.freeze(scripts),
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
