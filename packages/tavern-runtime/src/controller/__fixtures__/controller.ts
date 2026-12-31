import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { lowestWorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  decodeWorkshopTavernSnapshotBytes,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernApplyPlanSchemaV3,
  type WorkshopTavernInstallationOwnership,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';
import {
  type WorkshopDymodVerifiedReleaseEntry,
  type WorkshopDymodVerifiedReleaseReplacement,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import { vi } from 'vitest';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { WORKSHOP_TAVERN_LEDGER_ENTRY_NAME, decodeWorkshopTavernLedgerEntry } from '../../domain';
import { WorkshopTavernController } from '../controller';
import type { CreateScriptId } from '../kinds';
import { createWorkshopTavernOwnerBridge } from '../../entrypoint/owner-bridge';
import type { HostFailureReport, HostFailureReporter } from '../../host-operations/report';
import { createTavernHelperHostFixture, type TavernHelperHostFixtureOptions } from '../../entrypoint/__fixtures__/tavern-helper-host';
import { FakeAdapter } from './fake-adapter';
import { fromAsync } from '../../shared/__fixtures__/from-async';


export const channelId = 'channel_0123456789';
export const sessionNonce = 'session_0123456789';
export const installationId = '123e4567-e89b-42d3-a456-426614174000';
export const artifactSha256 = 'a'.repeat(64);
export const releaseDocumentSha256 = 'b'.repeat(64);
export const indexSha256 = 'c'.repeat(64);
export const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
export const imageUrl = 'https://images.example/portrait.webp';
export const packageId = 'mod:publisher.example';
export const upgradedArtifactSha256 = 'd'.repeat(64);
export const upgradedReleaseDocumentSha256 = 'e'.repeat(64);
export const registryValidFromEpochMilliseconds = 1_700_000_000_000;
export const registryExpiresAtEpochMilliseconds = 4_102_444_800_000;
export const managedRegexIds = [
  '123e4567-e89b-42d3-a456-426614174020',
  '123e4567-e89b-42d3-a456-426614174021',
] as const;
export const managedRegexEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ac1',
] as const;
export const capturedSnapshots = new Map<
  string,
  ReturnType<typeof decodeWorkshopTavernSnapshotBytes>
>();

export function planRelease(
  release: WorkshopTavernReleaseIdentityV1,
): WorkshopTavernPlanReleaseV1 {
  return {
    packageId: release.packageId,
    version: release.version,
    artifactSha256: release.artifact.sha256,
    releaseDocumentSha256: release.releaseDocumentSha256,
  };
}

export function registrySnapshotTransfer(): WorkshopTavernRegistrySnapshotTransferV1 {
  return {
    descriptorBytes: new Uint8Array([1, 2, 3]),
    indexBytes: new Uint8Array([4, 5, 6]),
  };
}

export function signedWorldbook(content = 'managed content') {
  const base = createDymodTestWorldbook();
  return {
    ...base, id: 1, comment: 'Example', content, constant: true, position: 'after_char' as const,
    extensions: { ...base.extensions, position: 4 },
  };
}

export function signedRegex(index: 0 | 1, version: string) {
  return {
    id: managedRegexIds[index],
    scriptName: `Managed Regex ${index}`,
    disabled: false,
    runOnEdit: false,
    findRegex: `/\\[RANDOM_${index}\\]/gu`,
    trimStrings: [],
    replaceString: `managed-${version}-${index}`,
    placement: [1 as const, 2 as const, 5 as const],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: true,
  };
}

function signedEntryKey(
  release: WorkshopTavernPlanReleaseV1,
  releaseEntryId: string,
): string {
  return `${release.packageId}\u0000${release.version}\u0000`
    + `${release.artifactSha256}\u0000${release.releaseDocumentSha256}\u0000`
    + releaseEntryId;
}

const signedEntryFixtures = new Map<string, WorkshopDymodVerifiedReleaseEntry>();
const signedPatchFixtures = new Map<string, WorkshopDymodVerifiedReleaseReplacement>();

export function registerSignedEntry(
  release: WorkshopTavernPlanReleaseV1,
  releaseEntryId: string,
  fixture: WorkshopDymodVerifiedReleaseEntry,
): void {
  signedEntryFixtures.set(signedEntryKey(release, releaseEntryId), fixture);
}

/** A signed `replace` entry of a release: its target and ordered patch. */
export function registerSignedPatch(
  release: WorkshopTavernPlanReleaseV1,
  fixture: WorkshopDymodVerifiedReleaseReplacement,
): void {
  signedPatchFixtures.set(signedEntryKey(release, fixture.entryId), fixture);
}

export function verifiedTransportFor(
  selectedPlan: WorkshopTavernApplyPlan,
  artifacts: readonly WorkshopTavernArtifactTransferV1[],
): WorkshopDymodVerifiedTransport {
  const releases: readonly WorkshopDymodVerifiedRegistryRelease[] =
    selectedPlan.evidence.map((release) => structuredClone(release));
  const releaseByKey = new Map(releases.map((release) => [
    `${release.packageId}\u0000${release.version}`,
    release,
  ]));
  const materials = artifacts.map((artifact) => {
    const selected = [
      ...selectedPlan.target.packages,
      ...selectedPlan.source.packages,
    ].find(({ release }) => (
      release.packageId === artifact.release.packageId
      && release.version === artifact.release.version
      && release.artifactSha256 === artifact.release.artifact.sha256
      && release.releaseDocumentSha256
        === artifact.release.releaseDocumentSha256
    ));
    if (!selected) throw new TypeError('Fixture artifact is not selected');
    const verifiedRelease = releaseByKey.get(
      `${selected.release.packageId}\u0000${selected.release.version}`,
    );
    if (!verifiedRelease) {
      throw new TypeError('Fixture verified release is unavailable');
    }
    return {
      release: verifiedRelease,
      package: {
        type: 'mod' as const,
        id: selected.release.packageId,
        name: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
        version: selected.release.version,
        displayName: 'Example',
        publisherId: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      entries: selected.entries.map((inventory) => {
        const fixture = signedEntryFixtures.get(signedEntryKey(
          selected.release,
          inventory.entryId,
        ));
        if (!fixture || fixture.kind !== inventory.kind) {
          throw new TypeError('Signed entry fixture is unavailable');
        }
        return fixture;
      }),
      replacements: (selectedPlan.target.packages.some(pkg => pkg === selected) ? selectedPlan.target : selectedPlan.source)
        .replacements.flatMap(({ declarations, kind }) => declarations.filter(d =>
          d.packageId === selected.release.packageId && d.version === selected.release.version)
          .map(d => ({ entryId: d.entryId, kind }))).map((patch) => {
        const fixture = signedPatchFixtures.get(signedEntryKey(selected.release, patch.entryId));
        if (!fixture || fixture.kind !== patch.kind) {
          throw new TypeError('Signed patch fixture is unavailable');
        }
        return fixture;
      }),
    };
  });
  return {
    registry: {
      identity: { ...selectedPlan.registry },
      validFromEpochMilliseconds: registryValidFromEpochMilliseconds,
      expiresAtEpochMilliseconds: registryExpiresAtEpochMilliseconds,
      releases,
    },
    materials,
  };
}

type ControllerOptions = ConstructorParameters<typeof WorkshopTavernController>[0];
type AppliedRuntimeState = Parameters<NonNullable<ControllerOptions['onApplySucceeded']>>[0];

/**
 * Every failure report a harness controller delivered, in order. The harness
 * injects this sink in place of the console-and-Sentry reporter; reset per test.
 */
export const failureReports: HostFailureReport[] = [];
const recordFailure: HostFailureReporter = (report) => { failureReports.push(report); };

export function resetControllerFixtures() {
  failureReports.length = 0;
  signedEntryFixtures.clear();
  signedPatchFixtures.clear();
  capturedSnapshots.clear();
}

/** The operations of the failures harness controllers reported, in order. */
export function reportedOperations(): string[] {
  return failureReports.map(({ operation }) => operation);
}

export function createHarness(
  adapter = new FakeAdapter(),
  options: Readonly<{
    now?: () => number;
    createRegexId?: () => string;
    createScriptId?: CreateScriptId;
    createInstallationId?: () => string;
    /** The clock of the controller's host deadlines; tests that move it pass virtual timers. */
    timers?: ControllerOptions['timers'];
    coreCardSource?: ControllerOptions['coreCardSource'];
  }> = {},
) {
  let nextId = 0;
  const verify = vi.fn(async (input: Readonly<{
    plan: WorkshopTavernApplyPlan;
    registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
    artifacts: readonly WorkshopTavernArtifactTransferV1[];
  }>): Promise<WorkshopDymodVerifiedTransport> => (
    verifiedTransportFor(input.plan, input.artifacts)
  ));
  /** The verified states handed to the runtime refresh, in order. */
  const runtimeRefreshes: AppliedRuntimeState[] = [];
  const awaitingEmission: ((event: WorkshopTavernHostMessage) => void)[] = [];
  const harness = {
    adapter,
    emitted: [] as WorkshopTavernHostMessage[],
    verify,
    runtimeRefreshes,
    /** The runtime refresh the next verified apply starts; replace to fail or hold it. */
    refreshRuntime: async (_state: AppliedRuntimeState): Promise<void> => undefined,
    controller: null as unknown as WorkshopTavernController,
    send: async (message: WorkshopTavernFrameMessage) => {
      await harness.controller.handle(message, (event) => {
        harness.emitted.push(event);
        for (const resolve of awaitingEmission.splice(0)) resolve(event);
      });
    },
    /**
     * Resolves with the next message the controller emits, for one that an
     * earlier action emits while it is still running, such as at a deadline.
     */
    nextEmitted: () => new Promise<WorkshopTavernHostMessage>((resolve) => { awaitingEmission.push(resolve); }),
  };
  harness.controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify: (input) => fromAsync(() => verify(input)) },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++nextId).padStart(8, '0')}`,
    createInstallationId: options.createInstallationId ?? (() => installationId),
    createRegexId: options.createRegexId,
    createScriptId: options.createScriptId,
    coreCardSource: options.coreCardSource,
    now: options.now,
    timers: options.timers,
    onApplySucceeded: (state) => fromAsync(async () => {
      runtimeRefreshes.push(state);
      await harness.refreshRuntime(state);
    }),
    reporter: recordFailure,
  });
  return harness;
}

export function frameBase() {
  return {
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
  } as const;
}

export function applyPreparedMessage(previewId: string, actionId: string) {
  return { ...frameBase(), type: 'apply-prepared', actionId, previewId } as const;
}

/** Applies a preview the card has outgrown, and returns what the Console says changed. */
export async function applyOutdated(harness: ReturnType<typeof createHarness>, previewId: string, actionId: string): Promise<unknown> {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await harness.send(applyPreparedMessage(previewId, actionId));
  return warn.mock.lastCall?.[1];
}

/**
 * Drops what only tests keep between actions: emitted messages, runtime
 * refresh records and captured snapshots. With `actionId`, it first
 * acknowledges that result as the page does after the transfer, so the
 * controller releases the replay tree and keeps the action identity. The
 * caller keeps whatever its next plan is built from.
 */
export function releaseTestHistory(harness: ReturnType<typeof createHarness>, actionId?: string): void {
  if (actionId !== undefined) harness.controller.acknowledgeResult(actionId);
  harness.emitted.length = 0;
  harness.runtimeRefreshes.length = 0;
  capturedSnapshots.clear();
}

export function capturedSnapshot(snapshotId: string) {
  const snapshot = capturedSnapshots.get(snapshotId);
  if (snapshot === undefined) {
    throw new TypeError('Expected captured snapshot fixture');
  }
  return snapshot;
}

type CurrentPlanInput = Readonly<{
  source: Readonly<{ packages: readonly Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>[] }>;
  target: Readonly<{ packages: readonly Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>[] }>;
}>;

/**
 * Fixture plans that name no entry-content version read at the lowest
 * version their kinds need, as a canonical writer tags them. A package
 * without patches declares none, and a side without replacements or card
 * scripts has none.
 */
export function currentPlan(input: object): WorkshopTavernApplyPlan {
  const plan = input as CurrentPlanInput;
  const tag = <Package extends Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>>(pkg: Package) => {
    return 'contentVersion' in pkg ? pkg : {
      ...pkg,
      contentVersion: lowestWorkshopEntryContentVersion(pkg.entries.map(({ kind }) => ({ type: kind }))),
    };
  };
  const side = (state: CurrentPlanInput['source']) => ({
    cardScripts: [],
    replacements: [],
    ...state,
    packages: state.packages.map(tag),
  });
  return workshopTavernApplyPlanSchemaV3.parse({
    ...plan,
    source: side(plan.source),
    target: side(plan.target),
  });
}

export function capturedSourcePackages(
  snapshot: ReturnType<typeof decodeWorkshopTavernSnapshotBytes>,
) {
  return snapshot.installation?.packages.flatMap((pkg) => {
    const entries = pkg.entries.flatMap((inventory) => {
      const enabled = inventory.kind === 'regex'
        ? snapshot.regexes.find(({ managed }) => (
            managed?.packageId === pkg.packageId
            && managed.entryId === inventory.entryId
          ))?.regex.enabled
        : inventory.kind === 'script'
          ? snapshot.scripts.find(({ managed }) => (
              managed?.packageId === pkg.packageId
              && managed.entryId === inventory.entryId
            ))?.script.enabled
          : snapshot.worldbookEntries.find(({ managed }) => (
              managed?.packageId === pkg.packageId
              && managed.entryId === inventory.entryId
            ))?.entry.enabled;
      return enabled === undefined ? [] : [{
        entryId: inventory.entryId,
        kind: inventory.kind,
        enabled,
      }];
    });
    const provides = snapshot.installation?.replacements.some(({ declarations }) => declarations
      .some(d => d.packageId === pkg.packageId && d.version === pkg.version));
    return entries.length === 0 && !provides && pkg.entries.length > 0 ? [] : [{
      ...(provides && { contentVersion: 4 }),
      release: {
        packageId: pkg.packageId,
        version: pkg.version,
        artifactSha256: pkg.artifactSha256,
        releaseDocumentSha256: pkg.releaseDocumentSha256,
      },
      entries,
    }];
  }) ?? [];
}

/** The replacements the captured Ledger records, as a plan source states them. */
export function capturedSourceReplacements(
  snapshot: ReturnType<typeof decodeWorkshopTavernSnapshotBytes>,
) {
  return (snapshot.installation?.replacements ?? []).map(({ target, kind, ownerVersion, declarations }) => ({
    target, kind, ownerVersion, declarations,
  }));
}

/** The plan source restates the Ledger's membership and the card it was recorded on. */
export function recordedMembership(
  snapshot: Readonly<{ installation?: Readonly<{ installedBuiltinDlcs?: readonly string[]; coreVersion?: string }> | null }>,
) {
  const installation = snapshot.installation;
  return installation?.installedBuiltinDlcs ? {
    installedBuiltinDlcs: [...installation.installedBuiltinDlcs],
    ...(installation.coreVersion && { coreVersion: installation.coreVersion }),
  } : {};
}

export function fixtureRelease(version: string, sha256: string, documentSha256: string): WorkshopTavernReleaseIdentityV1 {
  return {
    packageId, version, releaseDocumentSha256: documentSha256,
    artifact: { sha256, byteLength: 4, mediaType: 'application/vnd.daoyuan.dymod+zip' },
  };
}

export function buildPackagePlan(
  snapshot: ReturnType<typeof capturedSnapshot>,
  evidence: WorkshopTavernApplyPlan['evidence'],
  targetPackages: Omit<WorkshopTavernApplyPlan['target']['packages'][number], 'contentVersion'>[],
  sourcePackages = capturedSourcePackages(snapshot),
) {
  return currentPlan({
    kind: 'source-target', snapshotId: snapshot.snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 },
    evidence,
    source: {
      packages: sourcePackages, cardRegexes: [], primaryWorldbooks: [],
      replacements: capturedSourceReplacements(snapshot),
    },
    target: { packages: targetPackages, cardRegexes: [], primaryWorldbooks: [] },
  });
}

export function plan(
  snapshotId: string,
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    enabled = true,
    installed = true,
    installationOwnership = 'manual',
    bodyMode = 'restore-signed',
    entryKind = 'worldbook',
    entryIds = [entryId],
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    enabled?: boolean;
    installed?: boolean;
    installationOwnership?: WorkshopTavernInstallationOwnership;
    bodyMode?: 'preserve-current' | 'restore-signed';
    entryKind?: 'worldbook' | 'character';
    entryIds?: readonly string[];
  }> = {},
): WorkshopTavernApplyPlan {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease = fixtureRelease(version, sha256, documentSha256);
  const selectedPlan = buildPackagePlan(
    snapshot,
    installed && bodyMode === 'restore-signed' ? [selectedRelease] : [],
    installed
      ? [{
          release: planRelease(selectedRelease),
          installationOwnership,
          entries: entryIds.map((entryId) => ({
            entryId,
            kind: entryKind,
            enabled,
            body: { mode: bodyMode },
          })),
        }]
      : [],
  );
  if (!installed) return selectedPlan;
  for (const entryId of entryIds) {
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: entryKind,
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: signedWorldbook(),
      },
    });
  }
  return selectedPlan;
}

export function artifactTransfer(
  selectedPlan: WorkshopTavernApplyPlan,
): WorkshopTavernArtifactTransferV1 {
  const release = selectedPlan.evidence[0];
  if (release === undefined) throw new TypeError('Expected plan evidence');
  return {
    release: structuredClone(release),
    releaseDocumentBytes: new Uint8Array([1, 2, 3]),
    artifactBytes: new Uint8Array([4, 5, 6, 7]),
  };
}

export function characterPlan(
  snapshotId: string,
  displayName = '林雪',
  bodyMode: 'preserve-current' | 'restore-signed' = 'restore-signed',
): WorkshopTavernApplyPlan {
  const selectedPlan = plan(snapshotId, {
    entryKind: 'character',
    bodyMode,
  });
  registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
    entryId,
    kind: 'character',
    defaultEnabled: true,
    content: {
      displayName,
      images: [{ url: imageUrl, theme: 'default', tags: [] }],
      worldbook: signedWorldbook(),
    },
  });
  return selectedPlan;
}

export async function capture(harness: ReturnType<typeof createHarness>) {
  await harness.send({
    ...frameBase(),
    type: 'capture-snapshot',
    actionId: 'action_capture_0001',
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'snapshot') {
    const detail = event?.type === 'failure'
      ? `${event.code}/${event.diagnostic?.stage}/${event.diagnostic?.field}`
      : event?.type ?? 'none';
    throw new TypeError(`Expected snapshot, received ${detail}`);
  }
  const snapshot = decodeWorkshopTavernSnapshotBytes(event.snapshotBytes);
  capturedSnapshots.set(snapshot.snapshotId, snapshot);
  return snapshot;
}

export function removalPlan(
  snapshotId: string,
  removePackageIds: readonly string[],
  registry: WorkshopTavernApplyPlan['registry'] = {
    trustDomain: 'preview',
    generation: '1',
    indexSha256,
  },
): WorkshopTavernApplyPlan {
  const snapshot = capturedSnapshot(snapshotId);
  const sourcePackages = capturedSourcePackages(snapshot);
  const ownershipByPackageId = new Map(
    snapshot.installation?.packages.map((pkg) => (
      [pkg.packageId, pkg.installationOwnership] as const
    )) ?? [],
  );
  const removals = new Set(removePackageIds);
  return currentPlan({
    kind: 'source-target',
    snapshotId,
    registry,
    evidence: [],
    source: {
      packages: sourcePackages,
      cardRegexes: [],
      primaryWorldbooks: [],
      replacements: capturedSourceReplacements(snapshot),
    },
    target: {
      packages: sourcePackages
        .filter(({ release }) => !removals.has(release.packageId))
        .map((pkg) => ({
          release: pkg.release,
          installationOwnership:
            ownershipByPackageId.get(pkg.release.packageId) ?? 'manual',
          entries: pkg.entries.map((entry) => ({
            ...entry,
            body: { mode: 'preserve-current' as const },
          })),
        })),
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
}

export async function prepare(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlan,
  artifacts: readonly WorkshopTavernArtifactTransferV1[] =
    selectedPlan.evidence.length === 0
      ? []
      : selectedPlan.evidence.map((release) => ({
          release: structuredClone(release),
          releaseDocumentBytes: new Uint8Array([1, 2, 3]),
          artifactBytes: new Uint8Array([4, 5, 6, 7]),
        })),
) {
  await harness.send({
    ...frameBase(),
    type: 'prepare-apply',
    actionId: 'action_prepare_0001',
    plan: selectedPlan,
    registrySnapshot: registrySnapshotTransfer(),
    artifacts: [...artifacts],
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'prepared') {
    const detail = event?.type === 'failure'
      ? `${event.code}/${event.diagnostic?.stage}/${event.diagnostic?.field}`
      : event?.type ?? 'none';
    throw new TypeError(`Expected prepared, received ${detail}`);
  }
  return event;
}

export async function apply(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlan,
  actionId: string,
  artifacts?: readonly WorkshopTavernArtifactTransferV1[],
) {
  const prepared = await prepare(harness, selectedPlan, artifacts);
  await harness.send(applyPreparedMessage(prepared.previewId, actionId));
  const event = harness.emitted.at(-1);
  if (event?.type !== 'result') throw new TypeError('Expected apply result');
  return event;
}

export function managedLedger(adapter: FakeAdapter) {
  const ledgerEntry = adapter.state.worldbooks
    .flatMap((worldbook) => worldbook.entries)
    .find((candidate) => candidate.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
  if (!ledgerEntry) throw new TypeError('Expected managed ledger');
  const ledger = decodeWorkshopTavernLedgerEntry(ledgerEntry);
  if (!ledger) throw new TypeError('Expected decodable managed ledger');
  return ledger;
}

export const scriptEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ad0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ad1',
] as const;
export const managedScriptIds = [
  '123e4567-e89b-42d3-a456-426614174030',
  '123e4567-e89b-42d3-a456-426614174031',
  '123e4567-e89b-42d3-a456-426614174032',
] as const;

export function signedScript(index: 0 | 1, version: string) {
  return {
    name: `Status panel ${index}`,
    enabled: true,
    content: `globalThis.statusPanel = '${version}-${index}';`,
    info: `Status panel ${version}`,
    button: { enabled: true, buttons: [{ name: `Refresh ${version}`, visible: true }] },
    data: { version, layout: { columns: index + 1 } },
    export_with: { data: true, button: true },
  };
}

type ScriptPlanEntry = Readonly<{
  index: 0 | 1;
  enabled?: boolean;
  bodyMode?: 'preserve-current' | 'restore-signed';
}>;

export function scriptPlan(
  snapshotId: string,
  scripts: readonly ScriptPlanEntry[],
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    worldbook = false,
    regex = false,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    worldbook?: boolean;
    regex?: boolean;
  }> = {},
): WorkshopTavernApplyPlan {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease = fixtureRelease(version, sha256, documentSha256);
  const restoresSigned = worldbook || regex || scripts.some(
    ({ bodyMode = 'restore-signed' }) => bodyMode === 'restore-signed',
  );
  const entries: WorkshopTavernApplyPlan['target']['packages'][number]['entries'] = [];
  if (worldbook) entries.push({ entryId, kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } });
  if (regex) entries.push({ entryId: managedRegexEntryIds[0], kind: 'regex', enabled: true, body: { mode: 'restore-signed' } });
  for (const { index, enabled = true, bodyMode = 'restore-signed' } of scripts) {
    entries.push({ entryId: scriptEntryIds[index], kind: 'script', enabled, body: { mode: bodyMode } });
  }
  const selectedPlan = buildPackagePlan(
    snapshot, restoresSigned ? [selectedRelease] : [],
    [{ release: planRelease(selectedRelease), installationOwnership: 'manual', entries }],
  );
  const release = selectedPlan.target.packages[0]!.release;
  if (worldbook) {
    registerSignedEntry(release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: { displayName: '示例世界书', images: [], worldbook: signedWorldbook() },
    });
  }
  if (regex) {
    registerSignedEntry(release, managedRegexEntryIds[0], {
      entryId: managedRegexEntryIds[0],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(0, version),
    });
  }
  for (const { index } of scripts) {
    registerSignedEntry(release, scriptEntryIds[index], {
      entryId: scriptEntryIds[index],
      kind: 'script',
      defaultEnabled: true,
      content: signedScript(index, version),
    });
  }
  return selectedPlan;
}

/** `managedScriptIds` in the order entries first ask, stable per entry as the derived IDs are. */
function scriptIdSource(): CreateScriptId {
  const entries: string[] = [];
  return (_characterId, entryKey, attempt) => {
    if (!entries.includes(entryKey)) entries.push(entryKey);
    return managedScriptIds[(entries.indexOf(entryKey) + attempt) % managedScriptIds.length]!;
  };
}

/** Controller → adapter → real owner bridge → Tavern Helper host fixture. */
export function scriptHarness(options: TavernHelperHostFixtureOptions = {}) {
  const adapter = new FakeAdapter();
  const host = createTavernHelperHostFixture({ avatar: adapter.state.characterId, ...options });
  adapter.scriptHost = createSillyTavernWorkshopAdapter(
    createWorkshopTavernOwnerBridge(host.window),
  );
  return { adapter, host, harness: createHarness(adapter, { createScriptId: scriptIdSource() }) };
}

export function storedScripts(host: ReturnType<typeof createTavernHelperHostFixture>): unknown[] {
  const extension = host.server.read().data.extensions.tavern_helper as { scripts: unknown[] };
  return extension.scripts;
}

export function editCharacterScripts(
  host: ReturnType<typeof createTavernHelperHostFixture>,
  edit: (trees: Record<string, unknown>[]) => void,
): void {
  const trees = host.helper.characterTrees() as unknown as Record<string, unknown>[];
  edit(trees);
  // Helper's script panel writes through the same collection setter.
  (host.window as unknown as Record<string, (...args: unknown[]) => void>)
    .replaceScriptTrees!(trees, { type: 'character' });
}
