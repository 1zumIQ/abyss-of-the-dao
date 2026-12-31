import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { FakeAdapter, sameFixtureJson } from './__fixtures__/fake-adapter';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import {
  decodeWorkshopTavernSnapshotBytes,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernHostMessageCodec,
  workshopTavernHostMessageDataSchemaV8,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernSnapshot,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import {
  WorkshopDymodVerificationError,
  WorkshopDymodCryptoError,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import {
  workshopTavernMarkerSourceVectorsV1,
  workshopTavernPreservedLedgerRegexVectorsV1,
  workshopTavernUnrecordedLedgerRegexVectorsV1,
} from '@daoyuan/rules/tavern-apply/vectors';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  createSillyTavernWorkshopAdapter,
} from '../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernLedgerEntry,
  inspectWorkshopTavernEntryIdentity,
  workshopTavernInstallationLedgerCodec,
  type WorkshopTavernHostWorldbookEntry,
} from '../domain';
import { WorkshopTavernController } from './controller';
import {
  WorkshopTavernRuntimeEntitiesInvalidError,
  readWorkshopTavernRuntimeContent,
  projectWorkshopTavernRuntimeContent,
} from './inventory';
import { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';
import { createOwnerHost, type OwnerHost } from '../entrypoint/__fixtures__/owner-host';
import { persistedWorldbookEntry } from '../entrypoint/__fixtures__/worldbook-entry';
import {
  channelId,
  sessionNonce,
  installationId,
  artifactSha256,
  releaseDocumentSha256,
  indexSha256,
  entryId,
  imageUrl,
  packageId,
  upgradedArtifactSha256,
  upgradedReleaseDocumentSha256,
  registryValidFromEpochMilliseconds,
  registryExpiresAtEpochMilliseconds,
  managedRegexIds,
  managedRegexEntryIds,
  capturedSnapshots,
  buildPackagePlan,
  fixtureRelease,
  planRelease,
  registrySnapshotTransfer,
  signedWorldbook,
  signedRegex,
  registerSignedEntry,
  verifiedTransportFor,
  failureReports,
  resetControllerFixtures,
  reportedOperations,
  createHarness,
  frameBase,
  applyOutdated,
  applyPreparedMessage,
  capturedSnapshot,
  currentPlan,
  capturedSourcePackages,
  plan,
  artifactTransfer,
  characterPlan,
  capture,
  removalPlan,
  prepare,
  apply,
  managedLedger,
  signedScript,
  scriptPlan,
  scriptHarness,
  storedScripts,
  editCharacterScripts,
  releaseTestHistory,
} from './__fixtures__/controller';
import * as Effect from 'effect/Effect';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { untilAborted } from '../shared/host-effect';
import { runPromise } from '@daoyuan/effect-kit/run';

const uncontrolledRegexId = '123e4567-e89b-42d3-a456-426614174001';
const remappedRegexId = '123e4567-e89b-42d3-a456-426614174099';

const capacityTexts = new Map<string, string>();
/**
 * Capacity filler, built once per unit and length. Strings are immutable, so
 * the cases and records sharing one hold byte-for-byte the same content.
 */
function capacityText(unit: string, length: number): string {
  const key = `${length}:${unit}`;
  let text = capacityTexts.get(key);
  if (text === undefined) {
    text = unit.repeat(length);
    capacityTexts.set(key, text);
  }
  return text;
}

function builtinRegex(
  index: number,
  replaceString: string,
  enabled = true,
): WorkshopTavernObservedRegexV1 {
  return {
    id: `123e4567-e89b-42d3-a456-42661417401${index}`,
    scriptName: `Built-in random pool ${index}`,
    enabled,
    findRegex: `/\\[RANDOM_${index}\\]/gu`,
    replaceString,
    trimStrings: [],
    source: {
      userInput: true,
      aiOutput: true,
      slashCommand: false,
      worldInfo: true,
      reasoning: false,
    },
    destination: { display: true, prompt: true },
    runOnEdit: false,
    substituteRegex: index === 0 ? 0 : 2,
    minDepth: null,
    maxDepth: null,
  };
}

/** A stored global Regex the read model cannot represent, as a capture accounts for it. */
function unreadableGlobalRegex(id: string): CapturedWorkshopTavernState['unusableItems'][number] {
  return { scope: 'globalRegexes', position: 1, id, name: 'Unreadable', enabled: true };
}

function deferred<Value = void>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

/** A global or preset Regex as a snapshot names it: a locator, never a body. */
function externalLocator(
  scope: 'global' | 'preset',
  position: number,
  id: string,
  name: string,
): WorkshopTavernSnapshot['externalRegexes'][number] {
  return { scope, position, id, name, enabled: true };
}

function entry(
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    enabled = true,
  }: Readonly<{
    version?: string;
    sha256?: string;
    enabled?: boolean;
  }> = {},
): Omit<WorkshopTavernHostWorldbookEntry, 'uid'> {
  return {
    name: `[MOD][Example][${version}][${packageId}#${sha256.slice(0, 16)}]`
      + `[${entryId}]`,
    enabled,
    strategy: {
      type: 'constant',
      keys: [],
      keysSecondary: { logic: 'and_any', keys: [] },
      scanDepth: 'same_as_global',
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 4,
      order: 100,
    },
    content: 'managed content',
    probability: 100,
    recursion: {
      preventIncoming: false,
      preventOutgoing: false,
      delayUntil: null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  };
}

function managedRegexMarker(
  index: 0 | 1,
  version = '1.0.0',
  sha256 = artifactSha256,
): string {
  return `[MOD][Example][${version}]`
    + `[${packageId}#${sha256.slice(0, 16)}]`
    + `[${managedRegexEntryIds[index]}]`;
}

function adoptableRegex(): WorkshopTavernObservedRegexV1 {
  return {
    ...builtinRegex(0, 'managed-1.0.0-0'),
    id: uncontrolledRegexId,
    scriptName: managedRegexMarker(0),
  };
}

/**
 * Issues the planned Regex IDs in order, then fresh IDs no fixture names, so
 * an unexpected new identity shows up in the stored Regex and the Ledger.
 */
function regexIdSource(...planned: string[]): () => string {
  let unplanned = 0;
  return () => planned.shift() ?? `123e4567-e89b-42d3-a456-${String(++unplanned).padStart(12, '0')}`;
}

function managedRegexPlan(
  snapshotId: string,
  order: readonly (0 | 1)[],
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    bodyMode = 'restore-signed',
    enabled = true,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    bodyMode?: 'preserve-current' | 'restore-signed';
    enabled?: boolean;
  }> = {},
): WorkshopTavernApplyPlan {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease = fixtureRelease(version, sha256, documentSha256);
  const capturedPackages = capturedSourcePackages(snapshot);
  const capturedEntryIds = new Set(capturedPackages
    .filter(({ release }) => (
      release.packageId === packageId
      && release.version === version
      && release.artifactSha256 === sha256
      && release.releaseDocumentSha256 === documentSha256
    ))
    .flatMap(({ entries }) => entries.map(({ entryId }) => entryId)));
  const markerOrder = order.filter((index) => (
    !capturedEntryIds.has(managedRegexEntryIds[index])
  ));
  const markerSource = markerOrder.length > 0
    && markerOrder.every((index) => snapshot.regexes.some(({ regex }) => (
      regex.scriptName === managedRegexMarker(index, version, sha256)
    )))
      ? {
          release: planRelease(selectedRelease),
          entries: markerOrder.map((index) => ({
            entryId: managedRegexEntryIds[index],
            kind: 'regex' as const,
            enabled: snapshot.regexes.find(({ regex }) => (
              regex.scriptName === managedRegexMarker(index, version, sha256)
            ))!.regex.enabled,
          })),
        }
      : null;
  const selectedPlan = buildPackagePlan(
    snapshot,
    bodyMode === 'restore-signed' || markerSource !== null ? [selectedRelease] : [],
    [{
      release: planRelease(selectedRelease),
      installationOwnership: 'manual',
      entries: order.map((index) => ({
        entryId: managedRegexEntryIds[index],
        kind: 'regex' as const,
        enabled,
        body: { mode: bodyMode },
      })),
    }],
    markerSource === null ? capturedPackages : [...capturedPackages, markerSource],
  );
  for (const index of order) {
    registerSignedEntry(
      selectedPlan.target.packages[0]!.release,
      managedRegexEntryIds[index],
      {
        entryId: managedRegexEntryIds[index],
        kind: 'regex',
        defaultEnabled: true,
        content: signedRegex(index, version),
      },
    );
  }
  return selectedPlan;
}

/** Makes the fixture report skips like the adapter and records who may skip. */
function reportSkippedEntries(adapter: FakeAdapter, count = 1) {
  const allowed = new Map<string, boolean>();
  adapter.state = {
    ...adapter.state,
    bindings: { ...adapter.state.bindings, primary: 'User Primary' },
    worldbooks: [...adapter.state.worldbooks, { name: 'User Primary', entries: [] }],
  };
  const read = adapter.readWorldbook.bind(adapter);
  adapter.readWorldbook = (
    name: string,
    options?: Readonly<{ skipUnusableEntries?: boolean }>,
  ) => fromAsync(async () => {
    allowed.set(name, options?.skipUnusableEntries === true);
    return {
      ...await runPromise(read(name)),
      ...(options?.skipUnusableEntries === true
        ? { unusableItems: Array.from({ length: count }, (_, uid) => ({
            position: uid + 1, id: uid, name: `Third-party ${uid}`, enabled: true,
          })) }
        : {}),
    };
  });
  return allowed;
}

type CardRegexSwitch = WorkshopTavernApplyPlan['source']['cardRegexes'][number];
type CardRegexTransition = Readonly<{
  source: CardRegexSwitch;
  target: CardRegexSwitch;
}>;

function ordinaryRegexChange(
  snapshot: Awaited<ReturnType<typeof capture>>,
  regex: WorkshopTavernObservedRegexV1,
  enabled: boolean,
  entryId = 'daoyuan.regex.ordinary_fixture',
): CardRegexTransition {
  const source = snapshot.regexes.find(
    ({ regex: candidate }) => candidate.id === regex.id,
  );
  if (!source) throw new TypeError('Expected captured Regex source');
  const state = {
    sourceId: source.sourceId,
    entryId,
    sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
  };
  return {
    source: { ...state, enabled: regex.enabled },
    target: { ...state, enabled },
  };
}

function withCardRegexes(
  selectedPlan: WorkshopTavernApplyPlan,
  changes: readonly CardRegexTransition[],
): WorkshopTavernApplyPlan {
  return currentPlan({
    ...selectedPlan,
    source: {
      ...selectedPlan.source,
      cardRegexes: changes.map(({ source }) => source),
    },
    target: {
      ...selectedPlan.target,
      cardRegexes: changes.map(({ target }) => target),
    },
  });
}

function withPrimarySwitches(
  selectedPlan: WorkshopTavernApplyPlan,
  switches: readonly Readonly<{ sourceId: string; enabled: boolean }>[],
): WorkshopTavernApplyPlan {
  const snapshot = capturedSnapshot(selectedPlan.snapshotId);
  const sourceStates = switches.map(({ sourceId }) => {
    const source = snapshot.worldbookEntries.find(
      (entry) => entry.sourceId === sourceId,
    );
    if (source?.source !== 'primary') {
      throw new TypeError('Expected primary Worldbook source fixture');
    }
    return { sourceId, enabled: source.entry.enabled };
  });
  return currentPlan({
    ...selectedPlan,
    source: {
      ...selectedPlan.source,
      primaryWorldbooks: sourceStates,
    },
    target: {
      ...selectedPlan.target,
      primaryWorldbooks: switches,
    },
  });
}

async function prepareApply(
  adapter = new FakeAdapter(),
  options: Parameters<typeof createHarness>[1] = {},
) {
  const harness = createHarness(adapter, options);
  const snapshot = await capture(harness);
  const prepared = await prepare(harness, plan(snapshot.snapshotId));
  const applyMessage = (actionId: string) => applyPreparedMessage(prepared.previewId, actionId);
  return { adapter, harness, snapshot, applyMessage };
}

/** The managed Ledger entry's `extra`, as stored. */
function managedLedgerExtra(adapter: FakeAdapter): Readonly<Record<string, unknown>> {
  const ledgerEntry = adapter.state.worldbooks
    .flatMap((worldbook) => worldbook.entries)
    .find((candidate) => candidate.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
  if (!ledgerEntry) throw new TypeError('Expected managed ledger');
  return ledgerEntry.extra ?? {};
}

function tamperBeforeFinalCapture(
  adapter: FakeAdapter,
  tamper: () => void,
): void {
  adapter.beforeWorldbookReplacement = () => {
    adapter.beforeWorldbookReplacement = null;
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      tamper();
    };
  };
}

/** The final capture fails with `failure` every time it is read. */
function failFinalCapture(adapter: FakeAdapter, failure: Error): void {
  tamperBeforeFinalCapture(adapter, () => { adapter.scanError = failure; });
}

/**
 * The final capture fails once with `failure`. `beforeRecovery` runs just
 * before the recovery readback, which then reads the adapter's state again.
 */
function failFinalCaptureOnce(
  adapter: FakeAdapter,
  failure: Error,
  beforeRecovery: () => void = () => undefined,
): void {
  tamperBeforeFinalCapture(adapter, () => {
    adapter.scanError = failure;
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      adapter.scanError = null;
      beforeRecovery();
    };
  });
}

/**
 * Holds the recovery readback in flight until `release` resolves. Call it right
 * before an apply whose final capture fails once: the apply scans for its
 * preflight, its final capture, then its recovery.
 */
function holdRecoveryReadback(adapter: FakeAdapter) {
  const started = deferred<void>();
  const release = deferred<void>();
  const scanOwnership = adapter.scanOwnership.bind(adapter);
  const recoveryScan = adapter.scanCount + 3;
  adapter.scanOwnership = () => fromAsync(async () => {
    if (adapter.scanCount + 1 === recoveryScan) {
      started.resolve();
      await release.promise;
    }
    return runPromise(scanOwnership());
  });
  return { started: started.promise, release: release.resolve };
}

function finalCaptureTimeout() {
  return new WorkshopTavernAdapterError({
    stage: 'content-projection',
    field: 'worldbook-entry',
    reason: 'host-operation-timeout',
  });
}

beforeEach(resetControllerFixtures);

describe('Workshop Tavern controller', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('prepares removal from 60 installed mods while preserving retained content and identities', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    const template = managedRegexPlan(initial.snapshotId, [0]);
    const releases = Array.from({ length: 60 }, (_, index) => ({
      ...template.evidence[0]!,
      packageId: `mod:scale-${index}.example`,
    }));
    const packages = releases.map((release, packageIndex) => {
      const identity = planRelease(release);
      const entries = Array.from({ length: 12 }, (_, index) => {
        const entryId = `entry_01890d57-02d8-7cc1-98a1-${String(packageIndex * 12 + index).padStart(12, '0')}`;
        registerSignedEntry(identity, entryId, {
          entryId, kind: 'regex', defaultEnabled: true, content: signedRegex(0, '1.0.0'),
        });
        return { entryId, kind: 'regex' as const, enabled: true, body: { mode: 'restore-signed' as const } };
      });
      return { release: identity, installationOwnership: 'manual' as const, entries };
    });
    await apply(harness, currentPlan({
      ...template, evidence: releases, target: { ...template.target, packages },
    }), 'action_install_large_inventory');

    // A local display rename and edited body remain owned through the ledger.
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: harness.adapter.state.regexes.map((regex) => ({
        ...regex, scriptName: 'My renamed rule', replaceString: `My edit ${regex.id}`,
      })),
    };
    const removed = managedLedger(harness.adapter).packages[0]!;
    const removedIds = new Set(removed.entries.flatMap((entry) => entry.kind === 'regex' ? [entry.regexId] : []));
    const retained = harness.adapter.state.regexes.filter(({ id }) => !removedIds.has(id));
    const snapshot = await capture(harness);
    const result = await apply(harness, removalPlan(snapshot.snapshotId, [removed.packageId]), 'action_remove_large_inventory', []);

    expect(result.partial).toBe(false);
    expect(managedLedger(harness.adapter).packages.map(({ packageId }) => packageId))
      .toEqual(releases.slice(1).map(({ packageId }) => packageId));
    expect(harness.adapter.state.regexes).toEqual(retained);
  }, 30_000);

  it('prepares and applies a plan without SubtleCrypto', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_http_01');
    const first = managedLedger(harness.adapter);
    await capture(harness);
    expect(managedLedger(harness.adapter).installationId).toBe(first.installationId);
  });

  it('does not assign or preserve a Regex ID claimed by multiple ledger entries', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, managedRegexPlan(initial.snapshotId, [0, 1]), 'action_install_aliased_ledger');
    const baseline = await capture(harness);
    const preservation = managedRegexPlan(baseline.snapshotId, [0, 1], { bodyMode: 'preserve-current' });
    const ledger = managedLedger(harness.adapter);
    const sharedId = harness.adapter.state.regexes[0]!.id;
    const conflictingLedger = workshopTavernInstallationLedgerCodec.encode({
      ...ledger,
      packages: ledger.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => entry.kind === 'regex' ? { ...entry, regexId: sharedId } : entry),
      })),
    });
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? {
          ...entry, extra: { ...entry.extra, [WORKSHOP_TAVERN_EXTRA_KEY]: conflictingLedger },
        } : entry),
      })),
    };
    const conflicted = await capture(harness);
    expect(conflicted.regexes.find(({ regex }) => regex.id === sharedId)?.managed).toBeNull();
    const before = structuredClone(harness.adapter.state);
    const writes = harness.adapter.calls.length;
    await expect(prepare(harness, { ...preservation, snapshotId: conflicted.snapshotId }, []))
      .rejects.toThrow('Expected prepared');
    expect(harness.adapter.calls).toHaveLength(writes);
    expect(harness.adapter.state).toEqual(before);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each(['worldbook', 'character'] as const)(
    'migrates a legacy %s name in place without restoring edited content',
    async (entryKind) => {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId, { entryKind }), 'action_install_names_01');
      const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
      const legacyName = `[MOD][Example][1.0.0][${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`;
      const legacy = { ...installed, name: legacyName, content: 'my edited content', enabled: false };
      delete legacy.extra;
      // A shipped v1 Ledger has no replacement records.
      const { replacements: _replacements, ...legacyLedger } = managedLedger(harness.adapter);
      harness.adapter.state = {
        ...harness.adapter.state,
        worldbooks: harness.adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: book.entries.map((entry) => entry.uid === installed.uid ? legacy
            : entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? {
                ...entry,
                extra: {
                  ...entry.extra,
                  [WORKSHOP_TAVERN_EXTRA_KEY]: { schemaVersion: 1, data: legacyLedger },
                },
              } : entry),
        })),
      };
      const beforeRead = structuredClone(harness.adapter.state);
      const snapshot = await capture(harness);
      expect(harness.adapter.state).toEqual(beforeRead);
      expect(snapshot.worldbookEntries[0]?.managed).toMatchObject({ packageId, entryId, kind: entryKind });
      await apply(harness, plan(snapshot.snapshotId, {
        entryKind, enabled: false, bodyMode: 'preserve-current',
      }), 'action_migrate_names_01', []);
      const migrated = harness.adapter.state.worldbooks[0]!.entries[0]!;
      expect(migrated).toEqual({
        ...legacy,
        name: '[MOD][Example][1.0.0][示例世界书]',
        extra: {
          daoyuanWorkshopEntry: {
            schemaVersion: 1,
            data: { packageId, version: '1.0.0', artifactSha256, entryId, kind: entryKind },
          },
        },
      });
      const next = await capture(harness);
      await apply(harness, plan(next.snapshotId, {
        entryKind, enabled: false, bodyMode: 'preserve-current',
      }), 'action_repeat_names_01', []);
      expect(harness.adapter.state.worldbooks[0]!.entries).toHaveLength(3);
      expect(harness.adapter.state.worldbooks[0]!.entries[0]).toEqual(migrated);
    },
  );

  it('accounts for skipped primary entries without blocking the installation', async () => {
    const harness = createHarness();
    const allowed = reportSkippedEntries(harness.adapter);

    const snapshot = await capture(harness);

    expect(snapshot.unusableItems).toEqual([{
      scope: 'primaryWorldbook', position: 1, id: 0, name: 'Third-party 0', enabled: true,
    }]);
    expect(snapshot.coverage.primaryWorldbook).toBe(true);
    expect(snapshot.diagnostics).toEqual([]);
    expect(allowed.get(harness.adapter.state.bindings.primary!)).toBe(true);
    await apply(harness, plan(snapshot.snapshotId), 'action_install_with_skipped_01');
  });

  it('accounts for unusable Regex of every collection in one list', async () => {
    const adapter = new FakeAdapter();
    const unusableItems = (['characterRegexes', 'globalRegexes', 'presetRegexes'] as const)
      .map((scope, index) => ({
        scope, position: index + 1, id: `unusable-${index}`, name: `Unusable ${index}`, enabled: index !== 1,
      }));
    adapter.state = { ...adapter.state, unusableItems };

    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.unusableItems).toEqual(unusableItems);
    expect(snapshot.coverage).toMatchObject({
      characterRegexes: true, globalRegexes: true, presetRegexes: true,
    });
  });

  it('accounts for every skipped entry', async () => {
    const harness = createHarness();
    reportSkippedEntries(harness.adapter, 20);

    const { unusableItems } = await capture(harness);

    expect(unusableItems.map(({ position }) => position))
      .toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
  });

  it('keeps every managed Worldbook entry strict', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_strict_managed_01');
    const allowed = reportSkippedEntries(harness.adapter);
    const managedName = harness.adapter.state.worldbooks[0]!.name;

    await capture(harness);
    await runPromise(readWorkshopTavernRuntimeContent(harness.adapter));

    expect(allowed.get(managedName)).toBe(false);
  });

  it.each([
    ['applies the plan when no skipped entry shares its UID', 8, 'result'],
    ['refuses the plan before any write when a skipped entry shares its UID', 7, 'failure'],
  ] as const)('%s', async (_label, skippedUid, outcome) => {
    const harness = createHarness();
    const { extra: _extra, ...userEntry } = { ...entry(), uid: 7, name: 'User lore' };
    void _extra;
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [userEntry] }],
    };
    const read = harness.adapter.readWorldbook.bind(harness.adapter);
    harness.adapter.readWorldbook = (name: string) => fromAsync(async () => ({
      ...await runPromise(read(name)),
      ...(name === 'User Primary'
        ? { unusableItems: [{ position: 2, id: skippedUid, name: 'Twin', enabled: true }] }
        : {}),
    }));
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(plan(snapshot.snapshotId), [{
      sourceId: snapshot.worldbookEntries[0]!.sourceId,
      enabled: false,
    }]);

    if (outcome === 'result') {
      await apply(harness, selectedPlan, 'action_apply_distinct_uid_01');
      expect(harness.adapter.state.worldbooks[0]?.entries[0]?.enabled).toBe(false);
      return;
    }
    const writes = harness.adapter.calls.length;
    await expect(prepare(harness, selectedPlan)).rejects.toThrow();
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'verification-failed' });
    expect(harness.adapter.calls).toHaveLength(writes);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('treats a deleted primary Worldbook as none and reports it', async () => {
    const harness = createHarness();
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'Deleted Primary' },
    };

    const snapshot = await capture(harness);

    expect(snapshot.worldbookEntries).toEqual([]);
    expect(snapshot.diagnostics).toEqual([{ code: 'primary-worldbook-missing' }]);
    await expect(runPromise(readWorkshopTavernRuntimeContent(harness.adapter)))
      .resolves.toMatchObject({ builtins: new Map(), worldbookNames: [] });
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-with-deleted-primary');
    expect(projectWorkshopTavernRuntimeContent(harness.runtimeRefreshes.at(-1)!))
      .toEqual(await runPromise(readWorkshopTavernRuntimeContent(harness.adapter)));
  });

  it('turns script features off when no one can read the script collection', async () => {
    const harness = createHarness();
    harness.adapter.captureCharacterScripts = () => fromAsync(async () => {
      throw new WorkshopTavernAdapterError({
        stage: 'content-projection', field: 'character-scripts', reason: 'schema-invalid',
      });
    });

    const snapshot = await capture(harness);

    expect(snapshot.coverage.characterScripts).toBe(false);
    expect(snapshot.diagnostics).toEqual([{ code: 'third-party-scripts-unreadable' }]);
  });

  it('still fails a capture when the bridge returns a malformed script response', async () => {
    const harness = createHarness();
    harness.adapter.captureCharacterScripts = () => fromAsync(async () => {
      throw new WorkshopTavernAdapterError({
        stage: 'content-projection', field: 'character-scripts', reason: 'character-response-invalid',
      });
    });

    await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'action_capture_0002' });

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'host-incompatible' });
    expect(reportedOperations()).toContain('snapshot capture');
  });

  it('uses entry metadata after a display rename and rejects conflicting metadata', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_metadata_01');
    const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
    expect(installed.name).toBe('[MOD][Example][1.0.0][示例世界书]');
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.uid === installed.uid
          ? { ...entry, name: 'my readable name' } : entry),
      })),
    };
    const renamed = await capture(harness);
    expect(renamed.worldbookEntries[0]?.managed).toMatchObject({ packageId, entryId, artifactSha256 });
    expect(renamed.diagnostics).toEqual([]);
    expect((await runPromise(readWorkshopTavernRuntimeContent(harness.adapter))).entities).toMatchObject([{ entryId }]);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.uid === installed.uid ? {
          ...entry,
          name: `[MOD][Example][1.0.0][${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`,
          extra: { daoyuanWorkshopEntry: { schemaVersion: 999, data: {} } },
        } : entry),
      })),
    };
    await expect(runPromise(readWorkshopTavernRuntimeContent(harness.adapter)))
      .rejects.toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
    const invalid = await capture(harness);
    const before = harness.adapter.calls.length;
    await expect(prepare(harness, plan(invalid.snapshotId)))
      .rejects.toThrow('Expected prepared');
    expect(harness.adapter.calls).toHaveLength(before);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    { kind: 'character', mvuScope: 'plot', name: '[MOD][Example][1.0.0][小明][mvu_plot]' },
    { kind: 'worldbook', mvuScope: 'update', name: '[MOD][Example][1.0.0][小明][mvu_update]' },
  ] as const)('adds the $mvuScope scope only to the installed $kind title', async ({ kind, mvuScope, name }) => {
    const harness = createHarness();
    const install = plan((await capture(harness)).snapshotId, { entryKind: kind });
    const target = install.target.packages[0]!;
    target.contentVersion = 5;
    registerSignedEntry(target.release, entryId, {
      entryId, kind, defaultEnabled: true,
      content: {
        displayName: '小明', mvuScope, images: [],
        worldbook: { ...signedWorldbook('小明的设定'), constant: false, keys: ['小明'] },
      },
    });
    await apply(harness, install, 'install-scoped-entry');

    const installed = await capture(harness);
    expect(installed.worldbookEntries[0]).toMatchObject({
      managed: { entryId, kind },
      entry: { name, content: '小明的设定', strategy: { keys: ['小明'] } },
    });
    expect((await runPromise(readWorkshopTavernRuntimeContent(harness.adapter))).entities)
      .toMatchObject([{ entryId, kind, displayName: '小明', primaryKeys: ['小明'] }]);

    const retain = plan(installed.snapshotId, { entryKind: kind, bodyMode: 'preserve-current', enabled: false });
    await apply(harness, retain, 'retain-scoped-entry', []);
    expect((await capture(harness)).worldbookEntries[0]?.entry).toMatchObject({ name, enabled: false });
  });

  it('uses signed metadata to clear a stale MVU scope while retaining the edited body', async () => {
    const harness = createHarness();
    const install = plan((await capture(harness)).snapshotId);
    await apply(harness, install, 'install-unscoped-entry');
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map(book => ({
        ...book,
        entries: book.entries.map(entry => entry.name.startsWith('[MOD]')
          ? { ...entry, name: `${entry.name}[mvu_plot]`, content: 'Local edit' } : entry),
      })),
    };
    const repair = plan((await capture(harness)).snapshotId, { bodyMode: 'preserve-current' });
    await apply(harness, { ...repair, evidence: install.evidence }, 'restore-signed-scope');
    expect((await capture(harness)).worldbookEntries[0]?.entry).toMatchObject({
      name: '[MOD][Example][1.0.0][示例世界书]', content: 'Local edit',
    });
  });

  it('restores the default title when signed content omits an installed MVU scope', async () => {
    const harness = createHarness();
    const install = plan((await capture(harness)).snapshotId);
    const target = install.target.packages[0]!;
    target.contentVersion = 5;
    registerSignedEntry(target.release, entryId, {
      entryId, kind: 'worldbook', defaultEnabled: true,
      content: { displayName: '示例世界书', mvuScope: 'plot', images: [], worldbook: signedWorldbook() },
    });
    await apply(harness, install, 'install-plot-only');
    const installed = await capture(harness);
    const upgrade = plan(installed.snapshotId, {
      version: '2.0.0', sha256: upgradedArtifactSha256, documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(harness, upgrade, 'upgrade-default-scope');
    expect((await capture(harness)).worldbookEntries[0]?.entry).toMatchObject({
      uid: installed.worldbookEntries[0]!.entry.uid, name: '[MOD][Example][2.0.0][示例世界书]',
    });
  });

  it('keeps same-named entries distinct and preserves brackets in their titles', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    const entryIds = [entryId, managedRegexEntryIds[0]];
    const selectedPlan = plan(initial.snapshotId, { entryIds });
    for (const entryId of entryIds) registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId, kind: 'worldbook', defaultEnabled: true,
      content: { displayName: '示例[同名]', images: [], worldbook: signedWorldbook() },
    });
    await apply(harness, selectedPlan, 'action_install_same_names_01');
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries.map(({ entry }) => entry.name))
      .toEqual(['[MOD][Example][1.0.0][示例[同名]]', '[MOD][Example][1.0.0][示例[同名]]']);
    expect(snapshot.worldbookEntries.map(({ managed }) => managed?.entryId)).toEqual(entryIds);
    expect(new Set(snapshot.worldbookEntries.map(({ entry }) => entry.uid)).size).toBe(2);
    await apply(harness, removalPlan(snapshot.snapshotId, [packageId]), 'action_remove_same_names_01', []);
    expect(harness.adapter.state.worldbooks[0]!.entries).toHaveLength(2);
  });

  it.each(['hash', 'kind', 'duplicate'] as const)(
    'rejects %s contradictions in entry metadata without writing',
    async (contradiction) => {
        const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_contradiction_01');
      const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
      harness.adapter.state = {
        ...harness.adapter.state,
        worldbooks: harness.adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: contradiction === 'duplicate'
            ? [...book.entries, { ...installed, uid: 100 }]
            : book.entries.map((entry) => entry.uid !== installed.uid ? entry : {
                ...entry,
                extra: { daoyuanWorkshopEntry: {
                  schemaVersion: 1,
                  data: {
                    packageId, version: '1.0.0', entryId,
                    artifactSha256: contradiction === 'hash'
                      ? `${artifactSha256.slice(0, 16)}${'b'.repeat(48)}` : artifactSha256,
                    kind: contradiction === 'kind' ? 'character' : 'worldbook',
                  },
                } },
              }),
        })),
      };
      const snapshot = await capture(harness);
      const before = harness.adapter.calls.length;
      await expect(prepare(harness, plan(snapshot.snapshotId))).rejects.toThrow('Expected prepared');
      expect(harness.adapter.calls).toHaveLength(before);
      await expect(runPromise(readWorkshopTavernRuntimeContent(harness.adapter)))
        .rejects.toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it.each(['preflight', 'readback'] as const)(
    'detects metadata loss during %s',
    async (phase) => {
      const harness = createHarness();
      const initial = await capture(harness);
      const snapshot = await apply(harness, plan(initial.snapshotId), 'action_install_metadata_loss_01');
      harness.controller.acknowledgeResult(snapshot.actionId);
      capturedSnapshots.set(snapshot.snapshotId, decodeWorkshopTavernSnapshotBytes(snapshot.snapshotBytes));
      const prepared = await prepare(harness, plan(snapshot.snapshotId, { bodyMode: 'preserve-current', enabled: false }), []);
      const removeMetadata = () => {
        harness.adapter.state = {
          ...harness.adapter.state,
          worldbooks: harness.adapter.state.worldbooks.map((book) => ({
            ...book,
            entries: book.entries.map((entry) => {
              if (!entry.name.startsWith('[MOD]')) return entry;
              const withoutMetadata = { ...entry };
              delete withoutMetadata.extra;
              return withoutMetadata;
            }),
          })),
        };
      };
      harness.adapter.calls.length = 0;
      if (phase === 'preflight') removeMetadata();
      else tamperBeforeFinalCapture(harness.adapter, removeMetadata);
      const outdated = await applyOutdated(harness, prepared.previewId, 'action_apply_metadata_loss_01');
      expect(outdated).toEqual(phase === 'preflight' ? expect.objectContaining({ reason: 'source-state-changed' }) : undefined);
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: phase === 'preflight' ? 'stale' : 'partial-apply',
        partial: phase === 'readback',
      });
      if (phase === 'preflight') expect(harness.adapter.calls).toEqual([]);
      if (phase === 'readback') {
        expect(reportedOperations()).toContain('prepared apply');
      } else expect(failureReports).toEqual([]);
    },
  );

  it('pins the modal session and permanently invalidates a role switch', async () => {
    const harness = createHarness();
    await harness.controller.pinCurrentCharacter(
      (event) => harness.emitted.push(event),
    );
    await capture(harness);
    harness.adapter.state = {
      ...harness.adapter.state,
      characterId: 'other-character.png',
    };

    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'session-invalidated',
      reason: 'character-changed',
    });
    harness.adapter.state = {
      ...harness.adapter.state,
      characterId: 'character-avatar.png',
    };
    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_0002',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'session-invalid',
      partial: false,
    });
  });

  it('ignores a chat reload while the pinned character is unchanged', async () => {
    const harness = createHarness();
    await harness.controller.pinCurrentCharacter(
      (event) => harness.emitted.push(event),
    );
    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );
    await capture(harness);

    expect(harness.emitted.at(-1)?.type).toBe('snapshot');
  });

  it.each(['pin', 'change'] as const)(
    'keeps a rejected in-flight character %s silent after teardown',
    async (operation) => {
      const harness = createHarness();
      if (operation === 'change') {
        await harness.controller.pinCurrentCharacter(
          (event) => harness.emitted.push(event),
        );
      }
      let rejectRead!: (error: unknown) => void;
      harness.adapter.getCurrentCharacterId = () => fromAsync(() => new Promise<string>(
        (_resolve, reject) => {
          rejectRead = reject;
        },
      ));
      const pending = operation === 'pin'
        ? harness.controller.pinCurrentCharacter(
            (event) => harness.emitted.push(event),
          )
        : harness.controller.handleCharacterChange(
            (event) => harness.emitted.push(event),
          );

      harness.controller.invalidate();
      rejectRead(new Error('session teardown'));
      await pending;

      expect(failureReports).toEqual([]);
      expect(harness.emitted).toEqual([]);
    },
  );

  it('derives snapshot coverage from the capabilities captured this time', async () => {
    const adapter = new FakeAdapter();
    adapter.failGlobalRegex = true;
    const harness = createHarness(adapter);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await capture(harness);
    const snapshot = await capture(harness);

    // The same missing scope is said once, not on every capture.
    expect(consoleWarn).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({ scope: 'globalRegexes' }));
    expect(snapshot.coverage).toEqual({
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: false,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
      characterScripts: false,
      scriptExecution: false,
    });
    expect(snapshot.environment.runtime).toEqual({
      sillyTavernVersion: '1.18.0',
      tavernHelperVersion: '4.8.19',
    });
  });

  it('preserves required content and the next optional scope when global count exceeds remaining capacity', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [builtinRegex(0, 'Required character content')],
      externalRegexes: [
        ...Array.from({ length: 16_384 }, (_, index) => externalLocator('global', index + 1, `global-${index}`, 'Global content')),
        externalLocator('preset', 1, 'preset-0', 'Active preset content'),
      ],
    };

    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.regexes).toMatchObject([
      { regex: { replaceString: 'Required character content' } },
    ]);
    expect(snapshot.externalRegexes).toEqual([externalLocator('preset', 1, 'preset-0', 'Active preset content')]);
    expect(snapshot.coverage).toMatchObject({ globalRegexes: false, presetRegexes: true });
  });

  describe('optional scope canonical byte capacity', () => {
    let adapter: FakeAdapter | undefined;
    const globalLocators = Array.from({ length: 64 }, (_, index) => (
      externalLocator('global', index + 1, `global-${index}`, 'Global content')
    ));

    beforeEach(async () => {
      // Required character content that leaves less room than the global
      // locators need and more than the preset locator does.
      // Text fields are bounded, so the content spans several required Regexes.
      const withRequired = (length: number) => {
        const fixture = new FakeAdapter();
        fixture.state = {
          ...fixture.state,
          regexes: [
            ...Array.from({ length: 27 }, (_, index) => ({
              ...builtinRegex(0, capacityText('x', 6_000_000)), id: `required-${index}`,
            })),
            { ...builtinRegex(0, capacityText('x', length)), id: 'required-last' },
          ],
        };
        return fixture;
      };
      const probe = createHarness(withRequired(1));
      await capture(probe);
      const event = probe.emitted.at(-1);
      if (event?.type !== 'snapshot') throw new TypeError('Expected the probe snapshot');
      // Each further ASCII unit of the required content adds one canonical byte.
      adapter = withRequired(1 + WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes - event.snapshotBytes.byteLength - 1_024);
      adapter.state = {
        ...adapter.state,
        externalRegexes: [...globalLocators, externalLocator('preset', 1, 'preset-0', 'Active preset content')],
      };
    });

    afterEach(() => {
      adapter = undefined;
    });

    it('omits a whole optional scope that exceeds canonical byte capacity', async () => {
      if (!adapter) throw new Error('Capacity fixture is unavailable');
      const snapshot = await capture(createHarness(adapter));

      expect(snapshot.regexes).toHaveLength(28);
      expect(snapshot.externalRegexes).toEqual([externalLocator('preset', 1, 'preset-0', 'Active preset content')]);
      expect(snapshot.coverage).toMatchObject({ globalRegexes: false, presetRegexes: true });
    });
  });

  it('returns a successful apply when new required content displaces optional Regex coverage', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      externalRegexes: Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.entries }, (_, index) => (
        externalLocator('global', index + 1, `global-${index}`, 'External content')
      )),
    };
    const harness = createHarness(adapter);
    const before = await capture(harness);
    expect(before.coverage.globalRegexes).toBe(true);

    const result = await apply(harness, plan(before.snapshotId), 'apply_capacity_0123456789');
    const after = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);

    expect(result.partial).toBe(false);
    expect(after.installation?.packages).toHaveLength(1);
    expect(after.worldbookEntries).toHaveLength(1);
    expect(after.coverage.globalRegexes).toBe(false);
    expect(after.externalRegexes).toEqual([]);
  }, 30_000);

  describe('installation snapshot capacity', () => {
    // A NUL expands to six canonical bytes. Each complete row contributes
    // 24 MiB to the snapshot regardless of the per-field text allowance.
    const escapedRowLength = 4 * 1_024 * 1_024;

    // The four package shapes and artifact sizes that exposed #421.
    const shapes = [
      { entries: 6, contentBytes: 2_794_756, artifactBytes: 16_780_366, script: false },
      { entries: 5, contentBytes: 3_337_628, artifactBytes: 16_781_005, script: false },
      { entries: 5, contentBytes: 2_740_001, artifactBytes: 16_504_028, script: true },
      { entries: 5, contentBytes: 2_794_751, artifactBytes: 16_779_946, script: true },
    ];

    function addCapacityPackage(snapshot: Awaited<ReturnType<typeof capture>>, index: number) {
      const shape = shapes[index]!;
      const release: WorkshopTavernReleaseIdentityV1 = {
        packageId: `mod:publisher.capacity_${index}`,
        version: '1.0.0',
        artifact: {
          sha256: String(index + 1).repeat(64), byteLength: shape.artifactBytes,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256: String(index + 5).repeat(64),
      };
      const targetEntries = Array.from({ length: shape.entries }, (_, entryIndex) => {
        const id = `entry_capacity_${index}_${entryIndex}`;
        registerSignedEntry(planRelease(release), id, {
          entryId: id, kind: 'worldbook', defaultEnabled: true,
          content: {
            displayName: `Capacity ${entryIndex}`, images: [],
            worldbook: { ...signedWorldbook(), content: capacityText('x', shape.contentBytes) },
          },
        });
        return { entryId: id, kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } };
      });
      if (shape.script) {
        registerSignedEntry(planRelease(release), `entry_capacity_script_${index}`, {
          entryId: `entry_capacity_script_${index}`, kind: 'script', defaultEnabled: false,
          content: { ...signedScript(0, '1.0.0'), enabled: false, content: capacityText('x', 2_795_018) },
        });
        targetEntries.push({ entryId: `entry_capacity_script_${index}`, kind: 'script', enabled: false,
          body: { mode: 'restore-signed' } });
      }
      const source = capturedSourcePackages(snapshot);
      return currentPlan({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256 },
        evidence: [release],
        source: { packages: source, cardRegexes: [], primaryWorldbooks: [] },
        target: {
          cardRegexes: [], primaryWorldbooks: [],
          packages: [
            ...source.map(pkg => ({ ...pkg, installationOwnership: 'manual',
              entries: pkg.entries.map(entry => ({ ...entry, body: { mode: 'preserve-current' } })) })),
            { release: planRelease(release), installationOwnership: 'manual', entries: targetEntries },
          ],
        },
      });
    }

    // Two series of one workload (#1334). The original series is the
    // historical control: it keeps every result, emitted message and capture,
    // and each replacement reads and serializes its book again. The calibrated
    // series acknowledges each result as the page does, clears only test
    // history, keeps the snapshot the next plan is built from, and replaces
    // books through the preflight-aware writer of current hosts.
    it.each(['original', 'calibrated'] as const)('captures the four-package installation and reads it again without repeating writes (%s series)', async (series) => {
      const { adapter, host, harness } = scriptHarness();
      const calibrated = series === 'calibrated';
      adapter.preflightAwareWorldbookWrites = calibrated;
      const worldbookReads = vi.spyOn(adapter, 'readWorldbook');
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 0, extra: {},
          name: 'Local lore', content: 'p'.repeat(737_963) }] }],
        regexes: [builtinRegex(0, 'r'.repeat(1_491_000))],
      };
      let snapshot = await capture(harness);
      for (let index = 0; index < shapes.length; index += 1) {
        const selectedPlan = addCapacityPackage(snapshot, index);
        worldbookReads.mockClear();
        const result = await apply(harness, selectedPlan, `capacity_apply_${index}`);
        expect(result.partial).toBe(false);
        // Reads that serialize a book: the preflight's when the managed book
        // already exists and, in the original series only, the replacement's
        // own precondition read.
        expect(worldbookReads.mock.calls.filter(([, options]) => !options?.observationOnly))
          .toHaveLength(index === 0 ? 0 : calibrated ? 1 : 2);
        if (calibrated) releaseTestHistory(harness, `capacity_apply_${index}`);
        snapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
        expect(snapshot.installation).toMatchObject({ revision: index + 1 });
        expect(snapshot.installation?.packages).toHaveLength(index + 1);
        if (index === 3) expect(result.snapshotBytes.byteLength).toBeGreaterThan(64 * 1_024 * 1_024);
        const writes = [...adapter.calls];
        harness.emitted.length = 0;
        const fresh = await capture(harness);
        expect(fresh.installation).toEqual(snapshot.installation);
        expect(fresh.worldbookEntries).toHaveLength(snapshot.worldbookEntries.length);
        expect(fresh.scripts.map(({ script }) => ({ enabled: script.enabled, content: script.content })))
          .toEqual(snapshot.scripts.map(({ script }) => ({ enabled: script.enabled, content: script.content })));
        expect(adapter.calls).toEqual(writes);
        if (calibrated) releaseTestHistory(harness);
        snapshot = fresh;
      }
      expect(snapshot.worldbookEntries).toHaveLength(22);
      expect(snapshot.regexes[0]?.regex.replaceString).toHaveLength(1_491_000);
      expect(snapshot.scripts).toHaveLength(2);
      expect(snapshot.scripts.every(({ script }) => !script.enabled && script.content.length === 2_795_018)).toBe(true);
      expect(managedLedger(adapter)).toMatchObject({ revision: 4 });
      expect(storedScripts(host)).toHaveLength(2);
    }, 60_000);

    it('rejects a target exceeding canonical bytes before any writes, including retained local content', async () => {
      const adapter = new FakeAdapter();
      adapter.state = { ...adapter.state, regexes: [
        ...Array.from({ length: 6 }, (_, index) => ({
          ...builtinRegex(0, capacityText('\u0000', escapedRowLength)), id: `local_${index}`,
        })),
        builtinRegex(1, capacityText('x', 1_024 * 1_024)),
      ] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = addCapacityPackage(snapshot, 0);
      await harness.send({ ...frameBase(), type: 'prepare-apply', actionId: 'capacity_overflow',
        plan: selectedPlan, registrySnapshot: registrySnapshotTransfer(), artifacts: [artifactTransfer(selectedPlan)] });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      expect(adapter.calls).toEqual([]);
      expect(adapter.state.worldbooks).toEqual([]);
      expect(failureReports).toEqual([]);
    }, 30_000);

    it('counts retained unusable items when refusing a target above the record cap', async () => {
      const adapter = new FakeAdapter();
      reportSkippedEntries(adapter);
      adapter.state = { ...adapter.state, regexes: Array.from(
        { length: WORKSHOP_TAVERN_READ_LIMITS.entries - 1 },
        (_, index) => ({ ...builtinRegex(0, ''), id: `local_${index}` }),
      ) };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      await harness.send({ ...frameBase(), type: 'prepare-apply', actionId: 'capacity_records',
        plan: selectedPlan, registrySnapshot: registrySnapshotTransfer(), artifacts: [artifactTransfer(selectedPlan)] });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      expect(adapter.calls).toEqual([]);
      expect(failureReports).toEqual([]);
    }, 30_000);

    it.each([
      { extraRecords: 0, stage: 'target-materialization' },
      { extraRecords: 1, stage: 'snapshot-encoding' },
    ] as const)('rechecks local collection growth at $stage before the first write', async ({ extraRecords, stage }) => {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId));
      adapter.state = { ...adapter.state, regexes: Array.from(
        { length: WORKSHOP_TAVERN_READ_LIMITS.entries + extraRecords },
        (_, index) => ({ ...builtinRegex(0, ''), id: `local_${index}` }),
      ) };
      await harness.send(applyPreparedMessage(prepared.previewId, 'capacity_fresh_records'));
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage, field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      // The same refusal as preparation: not a host fault for the console or Sentry.
      expect(failureReports).toEqual([]);
      expect(adapter.calls).toEqual([]);
      adapter.state = { ...adapter.state, regexes: [] };
      expect((await capture(harness)).installation).toBeNull();
      expect(adapter.calls).toEqual([]);
    }, 30_000);

    it('remeasures an equal-length edit whose escaping outgrows capacity after preparation', async () => {
      const adapter = new FakeAdapter();
      const rows = Array.from({ length: 6 }, (_, index) => ({
        ...builtinRegex(0, capacityText('\u0000', escapedRowLength)), id: `local_${index}`,
      }));
      const editedLength = 3 * 1_024 * 1_024;
      adapter.state = { ...adapter.state, regexes: [...rows, builtinRegex(1, capacityText('x', editedLength))] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId));
      // Same UTF-16 length; each NUL now takes six canonical bytes.
      adapter.state = { ...adapter.state, regexes: [...rows, builtinRegex(1, capacityText('\u0000', editedLength))] };
      await harness.send(applyPreparedMessage(prepared.previewId, 'capacity_equal_length'));
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage: 'snapshot-encoding', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      expect(failureReports).toEqual([]);
      expect(adapter.calls).toEqual([]);
    }, 30_000);

    it('budgets fresh preserved script runtime state before writing', async () => {
      const { adapter, host, harness } = scriptHarness();
      const initial = await capture(harness);
      await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'capacity_install_script');
      adapter.state = { ...adapter.state, regexes: Array.from({ length: 6 }, (_, index) => ({
        ...builtinRegex(0, capacityText('\u0000', index < 5
          ? escapedRowLength : Math.floor(23 * 1_024 * 1_024 / 6))),
        id: `local_${index}`,
      })) };
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, addCapacityPackage(snapshot, 0));
      editCharacterScripts(host, scripts => { scripts[0]!.info = 'i'.repeat(2 * 1_024 * 1_024); });
      const writes = [...adapter.calls];
      await harness.send(applyPreparedMessage(prepared.previewId, 'capacity_fresh_script'));
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      // The same refusal as preparation: not a host fault for the console or Sentry.
      expect(failureReports).toEqual([]);
      expect(adapter.calls).toEqual(writes);
      expect(managedLedger(adapter).revision).toBe(1);
    }, 30_000);
  });

  it('rejects required content above the expanded record capacity without writing', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: Array.from({ length: 16_385 }, (_, index) => ({
        ...builtinRegex(0, 'Required content'), id: `required-${index}`,
      })),
    };
    const harness = createHarness(adapter);

    await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'capture_over_capacity' });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', partial: false, diagnostic: { field: 'snapshot' },
    });
    expect(adapter.regexMutations).toEqual([]);
    expect(reportedOperations()).toContain('snapshot capture');
  });

  it('keeps Regex execution unknown when the host cannot state it', async () => {
    const adapter = new FakeAdapter();
    adapter.state = { ...adapter.state,
      environment: { runtime: null, extensions: [], regexExecution: null, scriptExecution: null },
      coverage: { ...adapter.state.coverage, runtime: false, extensions: false, regexExecution: false, scriptExecution: false },
    };
    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.coverage).toMatchObject({
      runtime: false,
      extensions: false,
      regexExecution: false,
    });
    expect(snapshot.environment).toEqual({
      runtime: null,
      extensions: [],
      regexExecution: null,
      scriptExecution: null,
    });
  });

  it('emits safe capture diagnostics without host content', async () => {
    const adapter = new FakeAdapter();
    const adapterError = new WorkshopTavernAdapterError(
      {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
      { cause: new Error('secret正文 from Private Regex') },
    );
    adapter.scanError = adapterError;
    const harness = createHarness(adapter);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_diagnostic_01',
    });

    // The scan failed, so the Ledger was never obtained; it is not an empty installation.
    expect(failureReports).toHaveLength(1);
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'snapshot capture',
      error: adapterError,
      actionId: 'action_capture_diagnostic_01',
      // The action's ID traces every report of this capture.
      traceId: 'action_capture_diagnostic_01',
      reason: 'size-limit-exceeded',
      fingerprint: ['tavern', 'snapshot capture', 'size-limit-exceeded', '-'],
      diagnostics: expect.objectContaining({ ledger: { status: 'not-read' } }),
    }));

    expect(harness.emitted.at(-1)).toEqual({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'failure',
      actionId: 'action_capture_diagnostic_01',
      code: 'host-incompatible',
      partial: false,
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
      // The page receives the same Ledger fact the Tavern runtime reported.
      evidence: { ledger: { status: 'not-read' } },
    });
  });

  it('reports an undefined adapter exception without replacing its value', async () => {
    const adapter = new FakeAdapter();
    adapter.scanOwnership = () => fromAsync(async () => { throw undefined; });
    const harness = createHarness(adapter);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_undefined_01',
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
    });
    expect(failureReports).toEqual([expect.objectContaining({
      operation: 'snapshot capture', traceId: 'action_capture_undefined_01', error: undefined,
    })]);
  });

  it('replays an install only until ACK and accepts the next save from its result', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);

    const applyMessage = applyPreparedMessage(prepared.previewId, 'action_apply_000001');
    await harness.send(applyMessage);

    const firstOutcome = harness.emitted.at(-1);
    expect(harness.adapter.calls).toEqual([
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ]);
    expect(harness.runtimeRefreshes).toHaveLength(1);
    const callCount = harness.adapter.calls.length;

    if (firstOutcome?.type !== 'result') throw new TypeError('Expected apply result');
    const delivered = structuredClone(firstOutcome.snapshotBytes, { transfer: [firstOutcome.snapshotBytes.buffer] });
    await harness.send(applyMessage);
    const replayedOutcome = harness.emitted.at(-1);
    if (replayedOutcome?.type !== 'result') {
      throw new TypeError('Expected replayed apply outcomes');
    }
    expect(replayedOutcome).toMatchObject({
      sourceSnapshotId: firstOutcome.sourceSnapshotId,
      snapshotId: firstOutcome.snapshotId,
    });
    expect([...replayedOutcome.snapshotBytes]).toEqual([...delivered]);
    harness.controller.acknowledgeResult(applyMessage.actionId);
    await harness.send(applyMessage);
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(harness.adapter.calls).toHaveLength(callCount);
    expect(harness.runtimeRefreshes).toHaveLength(1);

    capturedSnapshots.set(firstOutcome.snapshotId, decodeWorkshopTavernSnapshotBytes(Uint8Array.from(delivered)));
    const disable = plan(firstOutcome.snapshotId, { bodyMode: 'preserve-current', enabled: false });
    const second = await apply(harness, disable, 'action_apply_000002', []);
    expect(second.sourceSnapshotId).toBe(firstOutcome.snapshotId);
    // A delayed duplicate ACK must not consume the second result's replay.
    harness.controller.acknowledgeResult(firstOutcome.actionId);
    expect(harness.controller.resultWriter(second.actionId)()).toEqual(second.snapshotBytes);
    expect(managedLedger(harness.adapter).revision).toBe(2);
    expect(harness.adapter.state.worldbooks.flatMap(book => book.entries)
      .find(entry => entry.name.startsWith('[MOD]'))?.enabled).toBe(false);
  });

  async function installGroupedWorldbook() {
    const worldbooks = new Map<string, readonly unknown[]>();
    let bindings: WorkshopTavernCharacterBindings = {
      primary: null,
      additional: [],
    };
    const host = {
      getCurrentCharacterId: () => 'character-avatar.png',
      getCurrentCharacterName: () => 'Character',
      getWorldbookNames: () => [...worldbooks.keys()],
      getCharWorldbookNames: () => structuredClone(bindings),
      getWorldbook: (name: unknown) => structuredClone(worldbooks.get(String(name)) ?? []),
      readWorkshopWorldbookSnapshot: (name: unknown) => {
        const entries = worldbooks.get(String(name));
        return entries === undefined
          ? { status: 'absent' }
          : {
              status: 'present',
              raw: { entries: structuredClone(entries) },
              entries: structuredClone(entries),
            };
      },
      captureWorkshopCharacterRegexes: () => ({
        target: { sessionIndex: 1, avatar: 'character-avatar.png' },
        rawRegexes: [],
      }),
      captureWorkshopRegexExecution: () => ({
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      }),
      getWorkshopGlobalRegexes: () => [],
      getWorkshopPresetRegexes: () => [],
      mutateWorkshopCharacterRegexes: () => undefined,
      setWorkshopWorldbookEntriesEnabled: () => undefined,
      createOrReplaceWorldbook: (
        name: unknown,
        entries: unknown,
      ) => {
        worldbooks.set(String(name), structuredClone(entries as readonly unknown[]));
      },
      rebindWorkshopCharacterWorldbooks: (
        _characterId: unknown,
        expected: unknown,
        target: unknown,
      ) => {
        if (!sameFixtureJson(bindings, expected)) {
          throw new WorkshopTavernMutationConflictError();
        }
        bindings = structuredClone(target as WorkshopTavernCharacterBindings);
      },
    };
    const controller = new WorkshopTavernController({
      adapter: createSillyTavernWorkshopAdapter(host),
      artifactVerifier: {
        verify: ({ plan: selectedPlan, artifacts }) => fromAsync(async () => (
          verifiedTransportFor(selectedPlan, artifacts)
        )),
      },
      channelId,
      sessionNonce,
      releaseId: 'local-test',
      generation: 1,
      createOpaqueId: (() => {
        let nextId = 0;
        return () => `opaque_real_${String(++nextId).padStart(8, '0')}`;
      })(),
      createInstallationId: () => installationId,
    });
    const emitted: WorkshopTavernHostMessage[] = [];
    const send = async (message: WorkshopTavernFrameMessage) => {
      await controller.handle(message, (event) => emitted.push(event));
    };

    await send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_real_capture_01',
    });
    const captured = emitted.at(-1);
    if (captured?.type !== 'snapshot') throw new TypeError('Expected snapshot');
    const snapshot = decodeWorkshopTavernSnapshotBytes(captured.snapshotBytes);
    capturedSnapshots.set(snapshot.snapshotId, snapshot);
    const selectedPlan = plan(snapshot.snapshotId);
    const groupedWorldbookSource = signedWorldbook();
    const groupedWorldbook = {
      ...groupedWorldbookSource,
      extensions: {
        ...groupedWorldbookSource.extensions,
        group: 'weighted-group',
        group_override: true,
        group_weight: 250,
        use_group_scoring: true,
        outlet_name: '剧情出口',
        match_whole_words: true,
        case_sensitive: false,
        automation_id: 'automation-1',
        match_persona_description: true,
        match_character_description: true,
        match_character_personality: true,
        match_character_depth_prompt: true,
        match_scenario: true,
        match_creator_notes: true,
        triggers: ['normal', 'continue'] as Array<'normal' | 'continue'>,
        ignore_budget: true,
      },
    };
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: groupedWorldbook,
      },
    });
    await send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_real_prepare_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    const prepared = emitted.at(-1);
    if (prepared?.type !== 'prepared') throw new TypeError('Expected prepared');
    await send(applyPreparedMessage(prepared.previewId, 'action_real_apply_01'));

    expect(emitted.at(-1)).toMatchObject({ type: 'result', partial: false });
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const finalWorldbook = await runPromise(createSillyTavernWorkshopAdapter(host)
      .readWorldbook(managedName));
    return finalWorldbook.entries;
  }

  it('persists signed Worldbook group and activation fields through the real host adapter', async () => {
    const entries = await installGroupedWorldbook();
    const managedEntry = entries.find(
      ({ name }) => name !== WORKSHOP_TAVERN_LEDGER_ENTRY_NAME
        && name !== WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
    );
    expect(managedEntry).toMatchObject({
      group: 'weighted-group',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      outletName: '剧情出口',
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'automation-1',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'continue'],
      ignoreBudget: true,
    });
  });

  it('round-trips the encoded ledger through the real host adapter without a selection sidecar', async () => {
    const entries = await installGroupedWorldbook();
    const ledgerEntry = entries.find(
      ({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
    );
    expect(ledgerEntry && decodeWorkshopTavernLedgerEntry(ledgerEntry))
      .toMatchObject({ installationId, revision: 1, replacements: [] });
    expect(Object.keys(ledgerEntry?.extra ?? {})).toEqual([WORKSHOP_TAVERN_EXTRA_KEY]);
  });

  it('fails closed on an incompatible signed entry before any Tavern write', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const baselineWorldbook = signedWorldbook();
    const incompatibleWorldbook = {
      ...baselineWorldbook,
      keys: Array.from(
        { length: WORKSHOP_CONTENT_LIMITS.keywords + 1 },
        (_, index) => `key-${index}`,
      ),
    };
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: incompatibleWorldbook,
      },
    });

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_incompatible_worldbook_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'target-materialization', field: 'plan' },
    });
    expect(harness.adapter.calls).toEqual([]);
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_prepare_incompatible_worldbook_01',
      error: expect.objectContaining({
        findings: [expect.objectContaining({
          code: 'worldbook_primary_keywords_out_of_range',
        })],
      }),
    }));
  });

  it('leaves an unchanged Worldbook intact while applying an unrelated Regex switch', async () => {
    const adapter = new FakeAdapter();
    const ordinaryRegex = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [ordinaryRegex] };
    const harness = createHarness(adapter);
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_non_writable_preserved_install_01',
    );
    adapter.calls.length = 0;
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, groupWeight: 0 }
            : candidate
        )),
      })),
    };

    const before = structuredClone(adapter.state.worldbooks);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { bodyMode: 'preserve-current' }),
      [ordinaryRegexChange(snapshot, ordinaryRegex, false)],
    );
    await apply(harness, selectedPlan, 'action_apply_switch_skip_worldbook_01', []);

    expect(adapter.state.regexes).toEqual([{ ...ordinaryRegex, enabled: false }]);
    expect(adapter.state.worldbooks).toEqual(before);
  });

  describe('duplicate UIDs in a managed Worldbook', () => {
    const regex = builtinRegex(0, 'ordinary-target');
    let harness: ReturnType<typeof createHarness>;

    beforeEach(async () => {
      harness = createHarness();
      const { adapter } = harness;
      adapter.state = { ...adapter.state, regexes: [regex] };
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId, {
        entryIds: [entryId, 'entry_01890d57-02d8-7cc1-98a1-123456789abd'],
      }), 'action_install_before_uid_collision');
      adapter.calls.length = 0;
    });

    function shareUid(from: 'ordinary' | 'Binding', to: 'Binding' | 'Ledger' | 'second ordinary') {
      const { adapter } = harness;
      const book = adapter.state.worldbooks[0]!;
      const [first, second] = book.entries.filter(({ name }) => name.startsWith('[MOD]'));
      const entries = {
        ordinary: first!,
        'second ordinary': second!,
        Binding: book.entries.find(({ name }) => name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME)!,
        Ledger: book.entries.find(({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)!,
      };
      adapter.state = {
        ...adapter.state,
        worldbooks: [{
          ...book,
          entries: book.entries.map((entry) => entry === entries[to] ? { ...entry, uid: entries[from].uid } : entry),
        }],
      };
    }

    it.each([
      ['ordinary', 'Binding'], ['ordinary', 'Ledger'], ['Binding', 'Ledger'], ['ordinary', 'second ordinary'],
    ] as const)('rejects capture when %s and %s share a UID', async (from, to) => {
      shareUid(from, to);
      await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'capture_duplicate_uid' });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'host-incompatible', partial: false,
        diagnostic: { stage: 'content-projection', field: 'worldbook', reason: 'worldbook-entry-invalid' },
      });
      expect(harness.adapter.calls).toEqual([]);
    });

    it.each([
      ['ordinary', 'Binding', 'Regex switch'], ['Binding', 'Ledger', 'uninstall'],
    ] as const)('rejects a new %s/%s collision before a prepared %s', async (from, to, operation) => {
      const { adapter } = harness;
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, withCardRegexes(
        removalPlan(snapshot.snapshotId, operation === 'uninstall' ? [packageId] : []),
        [ordinaryRegexChange(snapshot, regex, false)],
      ));
      shareUid(from, to);
      const before = structuredClone(adapter.state);

      await harness.send(applyPreparedMessage(prepared.previewId, 'apply_duplicate_uid'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'write-failed', partial: false,
        diagnostic: { stage: 'apply-preflight', field: 'worldbook', reason: 'worldbook-entry-invalid' },
      });
      expect(adapter.calls).toEqual([]);
      expect(adapter.state.regexes).toEqual(before.regexes);
      expect(adapter.state.worldbooks).toEqual(before.worldbooks);
    });
  });

  it('rejects a binding above the current character Worldbook capacity before any write', async () => {
    const adapter = new FakeAdapter();
    const existingNames = Array.from(
      { length: WORKSHOP_TAVERN_READ_LIMITS.worldbooks },
      (_, index) => `Existing ${index + 1}`,
    );
    adapter.state = {
      ...adapter.state,
      bindings: { primary: null, additional: existingNames },
      worldbooks: existingNames.map((name) => ({ name, entries: [] })),
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_binding_limit_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook-bindings',
        reason: 'target-bindings-not-writable',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.bindings).toEqual({
      primary: null,
      additional: existingNames,
    });
    expect(adapter.state.worldbooks).toHaveLength(
      WORKSHOP_TAVERN_READ_LIMITS.worldbooks,
    );
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('keeps a verified apply successful when runtime refresh fails visibly', async () => {
    const refreshError = new Error('runtime refresh failure');
    const harness = createHarness();
    harness.refreshRuntime = async () => { throw refreshError; };
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_refresh_failure_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(failureReports).toEqual([expect.objectContaining({
      operation: 'post-apply runtime refresh', error: refreshError,
    })]);
  });

  it('delivers the verified result without waiting for runtime refresh', async () => {
    const harness = createHarness();
    const refresh = deferred<void>();
    harness.refreshRuntime = () => refresh.promise;
    const snapshot = await capture(harness);

    const result = await apply(
      harness,
      plan(snapshot.snapshotId),
      'action_apply_hanging_refresh_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(harness.runtimeRefreshes).toHaveLength(1);
    refresh.resolve();
  });

  it('persists automatic installation ownership through the next capture', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    await apply(
      harness,
      plan(snapshot.snapshotId, { installationOwnership: 'automatic' }),
      'action_apply_automatic_ownership_01',
    );

    expect(managedLedger(harness.adapter).packages).toEqual([
      expect.objectContaining({
        packageId,
        installationOwnership: 'automatic',
      }),
    ]);
    const captured = await capture(harness);
    expect(captured.installation?.packages).toEqual([
      expect.objectContaining({
        packageId,
        installationOwnership: 'automatic',
      }),
    ]);
  });

  it('keeps one owned integration across upgrade, downgrade, toggle, and uninstall', async () => {
    const harness = createHarness();
    const firstSnapshot = await capture(harness);
    const firstResult = await apply(
      harness,
      plan(firstSnapshot.snapshotId),
      'action_apply_lifecycle_01',
    );

    const managedName = `DaoYuan Workshop · ${installationId}`;
    const installedWorldbook = harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName);
    const installedUid = installedWorldbook?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.uid;
    expect(installedUid).toBeTypeOf('number');
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 1,
      packages: [{ packageId, version: '1.0.0' }],
    });
    expect(managedLedgerExtra(harness.adapter)).not.toHaveProperty(WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY);
    expect(decodeWorkshopTavernSnapshotBytes(firstResult.snapshotBytes))
      .not.toHaveProperty('componentSelection');

    const upgradeSnapshot = await capture(harness);
    const upgradePlan = plan(upgradeSnapshot.snapshotId, {
      version: '2.0.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(
      harness,
      upgradePlan,
      'action_apply_lifecycle_02',
      [artifactTransfer(upgradePlan)],
    );
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 2,
      packages: [{ packageId, version: '2.0.0' }],
    });
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.uid)
      .toBe(installedUid);

    const downgradeSnapshot = await capture(harness);
    const downgradePlan = plan(downgradeSnapshot.snapshotId);
    await apply(
      harness,
      downgradePlan,
      'action_apply_lifecycle_03',
      [artifactTransfer(downgradePlan)],
    );
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 3,
      packages: [{ packageId, version: '1.0.0' }],
    });

    const disableSnapshot = await capture(harness);
    const disablePlan = plan(disableSnapshot.snapshotId, {
      enabled: false,
      bodyMode: 'preserve-current',
    });
    await apply(
      harness,
      disablePlan,
      'action_apply_lifecycle_04',
      [],
    );
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.enabled)
      .toBe(false);
    expect(managedLedger(harness.adapter).revision).toBe(4);

    const enableSnapshot = await capture(harness);
    await apply(
      harness,
      plan(enableSnapshot.snapshotId, { bodyMode: 'preserve-current' }),
      'action_apply_lifecycle_05',
      [],
    );
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.enabled)
      .toBe(true);
    expect(managedLedger(harness.adapter).revision).toBe(5);

    const uninstallSnapshot = await capture(harness);
    await apply(
      harness,
      plan(uninstallSnapshot.snapshotId, { installed: false }),
      'action_apply_lifecycle_06',
      [],
    );
    const finalWorldbook = harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName);
    expect(finalWorldbook?.entries).toHaveLength(2);
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 6,
      packages: [],
    });
    expect(harness.adapter.state.bindings.additional).toContain(managedName);
    expect(harness.adapter.state.worldbooks).toHaveLength(1);
  });

  it('removes ledger-owned packages without release material or a selection sidecar', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_removal_only_install_01',
    );
    const installedLedger = managedLedger(harness.adapter);

    const removalSnapshot = await capture(harness);
    const selectedRemovalPlan = removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
      {
        trustDomain: 'preview',
        generation: '2',
        indexSha256: 'd'.repeat(64),
      },
    );
    const result = await apply(
      harness,
      selectedRemovalPlan,
      'action_apply_removal_only_01',
      [],
    );

    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: installedLedger.revision + 1,
      registry: selectedRemovalPlan.registry,
      packages: [],
    });
    expect(managedLedgerExtra(harness.adapter)).not.toHaveProperty(WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY);
    const managedName = `DaoYuan Workshop · ${installationId}`;
    expect(harness.adapter.state.worldbooks.find(
      ({ name }) => name === managedName,
    )?.entries).toHaveLength(2);
    expect(decodeWorkshopTavernSnapshotBytes(result.snapshotBytes))
      .toMatchObject({ installation: { packages: [], replacements: [] } });
  });

  async function removeFirstOfTwoPackages() {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    const firstPlan = plan(initialSnapshot.snapshotId);
    const firstPackage = firstPlan.target.packages[0]!;
    const secondPackageId = 'mod:publisher.second';
    const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
    const secondRelease = {
      packageId: secondPackageId,
      version: '1.0.0',
      artifact: {
        sha256: '9'.repeat(64),
        byteLength: 4,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      releaseDocumentSha256: '8'.repeat(64),
    } as const;
    const twoPackagePlan = currentPlan({
      ...firstPlan,
      evidence: [...firstPlan.evidence, secondRelease],
      target: {
        ...firstPlan.target,
        packages: [{
          ...firstPackage,
          entries: [...firstPackage.entries, {
            entryId: managedRegexEntryIds[0],
            kind: 'regex',
            enabled: true,
            body: { mode: 'restore-signed' },
          }],
        }, {
          release: planRelease(secondRelease),
          contentVersion: 5,
          installationOwnership: 'manual',
          entries: [{
            entryId: secondEntryId,
            kind: 'worldbook',
            enabled: false,
            body: { mode: 'restore-signed' },
          }, {
            entryId: managedRegexEntryIds[1],
            kind: 'regex',
            enabled: false,
            body: { mode: 'restore-signed' },
          }],
        }],
      },
    });
    registerSignedEntry(firstPackage.release, managedRegexEntryIds[0], {
      entryId: managedRegexEntryIds[0],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(0, '1.0.0'),
    });
    registerSignedEntry(planRelease(secondRelease), secondEntryId, {
      entryId: secondEntryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '保留世界书',
        mvuScope: 'update',
        images: [],
        worldbook: signedWorldbook(),
      },
    });
    registerSignedEntry(planRelease(secondRelease), managedRegexEntryIds[1], {
      entryId: managedRegexEntryIds[1],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(1, '1.0.0'),
    });
    await apply(
      harness,
      twoPackagePlan,
      'action_apply_partial_removal_install_01',
      [{
        ...artifactTransfer(firstPlan),
        release: structuredClone(firstPlan.evidence[0]!),
      }, {
        release: secondRelease,
        releaseDocumentBytes: new Uint8Array([1, 2, 3]),
        artifactBytes: new Uint8Array([4, 5, 6, 7]),
      }],
    );
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const retainedUid = (await capture(harness)).worldbookEntries.find(
      ({ managed }) => managed?.packageId === secondPackageId,
    )!.entry.uid;
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => (
        worldbook.name === managedName
          ? {
              ...worldbook,
              entries: worldbook.entries.map((candidate) => (
                candidate.uid === retainedUid
                  ? { ...candidate, content: 'retained local Worldbook body' }
                  : candidate
              )),
            }
          : worldbook
      )),
      regexes: harness.adapter.state.regexes.map((regex) => (
        regex.id === managedRegexIds[1]
          ? { ...regex, replaceString: 'retained local Regex body' }
          : regex
      )),
    };
    const retainedBefore = structuredClone(harness.adapter.state.worldbooks
      .find(({ name }) => name === managedName)?.entries
      .find(({ uid }) => uid === retainedUid));
    if (retainedBefore === undefined) {
      throw new TypeError('Expected retained package entry');
    }
    const retainedRegexBefore = structuredClone(harness.adapter.state.regexes
      .find(({ id }) => id === managedRegexIds[1]));
    if (retainedRegexBefore === undefined) {
      throw new TypeError('Expected retained package Regex');
    }

    const removalSnapshot = await capture(harness);
    await apply(harness, removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
      {
        trustDomain: 'preview',
        generation: '2',
        indexSha256: 'd'.repeat(64),
      },
    ), 'action_apply_partial_removal_01', []);

    return { adapter: harness.adapter, secondPackageId, secondEntryId, managedName, retainedUid, retainedBefore, retainedRegexBefore };
  }

  it('retains only the surviving package and its entries in the ledger after partial removal', async () => {
    const { adapter, secondPackageId, secondEntryId } = await removeFirstOfTwoPackages();
    expect(managedLedger(adapter).packages).toEqual([
      expect.objectContaining({
        packageId: secondPackageId,
        entries: [
          expect.objectContaining({ entryId: secondEntryId }),
          expect.objectContaining({ entryId: managedRegexEntryIds[1] }),
        ],
      }),
    ]);
  });

  it('preserves local edits and physical identities in the surviving package after partial removal', async () => {
    const { adapter, managedName, retainedUid, retainedBefore, retainedRegexBefore } = await removeFirstOfTwoPackages();
    expect(retainedBefore.name).toBe('[MOD][Example][1.0.0][保留世界书][mvu_update]');
    expect(adapter.state.worldbooks
      .find(({ name }) => name === managedName)?.entries
      .find(({ uid }) => uid === retainedUid))
      .toEqual(retainedBefore);
    expect(adapter.state.regexes.find(
      ({ id }) => id === managedRegexIds[0],
    )).toBeUndefined();
    expect(adapter.state.regexes.find(
      ({ id }) => id === managedRegexIds[1],
    )).toEqual(retainedRegexBefore);
  });

  it.each(['partial', 'reordered'] as const)(
    'rejects a zero-evidence target with a %s captured ledger inventory',
    async (shape) => {
        const harness = createHarness();
      const initialSnapshot = await capture(harness);
      const firstPlan = plan(initialSnapshot.snapshotId);
      const firstPackage = firstPlan.target.packages[0]!;
      registerSignedEntry(firstPackage.release, managedRegexEntryIds[0], {
        entryId: managedRegexEntryIds[0],
        kind: 'regex',
        defaultEnabled: true,
        content: signedRegex(0, '1.0.0'),
      });
      await apply(harness, currentPlan({
        ...firstPlan,
        target: {
          ...firstPlan.target,
          packages: [{
            ...firstPackage,
            entries: [...firstPackage.entries, {
              entryId: managedRegexEntryIds[0],
              kind: 'regex',
              enabled: true,
              body: { mode: 'restore-signed' },
            }],
          }],
        },
      }), `action_apply_zero_evidence_${shape}_install_01`, [{
        ...artifactTransfer(firstPlan),
        release: structuredClone(firstPlan.evidence[0]!),
      }]);
      const installedLedger = managedLedger(harness.adapter);
      expect(installedLedger.packages[0]?.entries).toHaveLength(2);

      const preserveSnapshot = await capture(harness);
      const preserveAll = removalPlan(preserveSnapshot.snapshotId, []);
      const retained = preserveAll.target.packages[0]!;
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: `action_prepare_zero_evidence_${shape}_01`,
        plan: {
          ...preserveAll,
          target: {
            ...preserveAll.target,
            packages: [{
              ...retained,
              entries: shape === 'partial'
                ? retained.entries.slice(0, 1)
                : [...retained.entries].reverse(),
            }],
          },
        },
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [],
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
      });
      expect(managedLedger(harness.adapter)).toEqual(installedLedger);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it('rejects a source plan that omits a present physical ledger entry', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_removal_scope_install_01',
    );
    const removalSnapshot = await capture(harness);

    const completeRemoval = removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
    );
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_removal_scope_01',
      plan: {
        ...completeRemoval,
        source: { ...completeRemoval.source, packages: [] },
      },
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
      },
    });
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('applies while a copy of an installed entry sits in the user\'s own Worldbook', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_copied_entry_install_01');
    const managedBook = harness.adapter.state.worldbooks[0]!;
    const installed = managedBook.entries.find((candidate) => (
      inspectWorkshopTavernEntryIdentity(candidate).status === 'valid'
    ))!;
    // SillyTavern's entry copy keeps every field, the identity metadata included.
    const copy = { ...structuredClone(installed), uid: 900 };
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'User Primary' },
      worldbooks: [...harness.adapter.state.worldbooks, { name: 'User Primary', entries: [copy] }],
    };
    const snapshot = await capture(harness);

    await apply(harness, removalPlan(snapshot.snapshotId, []), 'action_apply_copied_entry_preserve_01');

    expect(harness.adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([copy]);
    expect(managedLedger(harness.adapter).packages.map((pkg) => pkg.packageId)).toEqual([packageId]);
  });

  it('rejects restoring an installed entry the user moved into their own Worldbook', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_moved_entry_install_01');
    const managedBook = harness.adapter.state.worldbooks[0]!;
    const installed = managedBook.entries.find((candidate) => (
      inspectWorkshopTavernEntryIdentity(candidate).status === 'valid'
    ))!;
    // SillyTavern's entry move keeps every field and removes the original.
    const moved = { ...structuredClone(installed), uid: 900 };
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'User Primary' },
      worldbooks: [
        { ...managedBook, entries: managedBook.entries.filter((candidate) => candidate !== installed) },
        ...harness.adapter.state.worldbooks.slice(1),
        { name: 'User Primary', entries: [moved] },
      ],
    };
    const before = structuredClone(harness.adapter.state);
    const snapshot = await capture(harness);
    const restorePlan = plan(snapshot.snapshotId);
    harness.adapter.calls.length = 0;
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_moved_entry_01',
      plan: restorePlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(restorePlan)],
    });

    // Restoring it would leave two active copies, so nothing is prepared or written.
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
        packageId,
        entryId,
      },
    });
    expect(harness.adapter.calls).toEqual([]);
    expect(harness.adapter.state).toEqual(before);

    // Removing the package creates no copy, so the moved entry stays the user's.
    const removed = await capture(harness);
    await apply(harness, removalPlan(removed.snapshotId, [packageId]), 'action_apply_moved_entry_remove_01');
    expect(harness.adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([moved]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  describe('restoring a missing Worldbook entry after prepare', () => {
    async function prepareRestore() {
      const harness = createHarness();
      const { adapter } = harness;
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_before_restore');
      adapter.calls.length = 0;

      const managed = adapter.state.worldbooks[0]!;
      const installed = managed.entries.find((row) => inspectWorkshopTavernEntryIdentity(row).status === 'valid')!;
      const primaryEntries: WorkshopTavernHostWorldbookEntry[] = [];
      adapter.state = {
        ...adapter.state,
        bindings: { ...adapter.state.bindings, primary: 'User Primary' },
        worldbooks: [
          { ...managed, entries: managed.entries.filter((row) => row !== installed) },
          { name: 'User Primary', entries: primaryEntries },
        ],
      };
      const snapshot = await capture(harness);
      const { previewId } = await prepare(harness, plan(snapshot.snapshotId));
      return { harness, installed, managedName: managed.name, primaryEntries, previewId };
    }

    it.each(['metadata', 'marker'] as const)('refuses a %s copy added to the primary Worldbook', async (kind) => {
      const { harness, installed, primaryEntries, previewId } = await prepareRestore();
      primaryEntries.push(kind === 'metadata'
        ? { ...installed, uid: 900, name: 'My copy' }
        : { ...entry(), uid: 900 });
      const before = structuredClone(harness.adapter.state.worldbooks);

      expect(await applyOutdated(harness, previewId, 'action_apply_restore')).toMatchObject({ reason: 'source-coverage-changed' });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'stale',
        partial: false,
        diagnostic: { stage: 'apply-preflight', field: 'worldbook' },
      });
      expect(harness.adapter.calls).toEqual([]);
      expect(harness.adapter.state.worldbooks).toEqual(before);
    });

    it.each(['an unrelated entry', 'no entry'])('restores with %s added to the primary Worldbook', async (change) => {
      const { harness, managedName, primaryEntries, previewId } = await prepareRestore();
      if (change === 'an unrelated entry') primaryEntries.push({ ...entry(), uid: 900, name: 'My notes' });
      const expectedPrimary = structuredClone(primaryEntries);

      await harness.send(applyPreparedMessage(previewId, 'action_apply_restore'));

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
      const { worldbooks } = harness.adapter.state;
      const managed = worldbooks.find(({ name }) => name === managedName);
      expect(worldbooks.find(({ name }) => name === 'User Primary')?.entries).toEqual(expectedPrimary);
      expect(managed?.entries.filter((row) => row.enabled).map(inspectWorkshopTavernEntryIdentity))
        .toMatchObject([{ status: 'valid', identity: { packageId, entryId } }]);
    });
  });

  it('names the package entry of an unclaimed marker outside the managed Worldbook', async () => {
    const adapter = new FakeAdapter();
    // A marker the shared reader accepts but no signed release writes (lowercase namespace).
    const marker = `[mod][Example][1.0.0][${packageId}#0123456789abcdef][entry_copied]`;
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: marker }] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_unclaimed_marker_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
        packageId,
        entryId: 'entry_copied',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('writes verified Registry and release authority during a preserve apply', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_verified_authority_initial_01',
    );

    const preserveSnapshot = await capture(harness);
    const verifiedRegistryIdentity = {
      trustDomain: 'preview' as const,
      generation: '7',
      indexSha256: '2'.repeat(64),
    };
    const preservePlan = currentPlan({
      ...plan(preserveSnapshot.snapshotId, {
        bodyMode: 'preserve-current',
      }),
      registry: verifiedRegistryIdentity,
    });
    harness.verify.mockResolvedValueOnce({
      registry: {
        identity: verifiedRegistryIdentity,
        validFromEpochMilliseconds: registryValidFromEpochMilliseconds,
        expiresAtEpochMilliseconds: registryExpiresAtEpochMilliseconds,
        releases: [],
      },
      materials: [],
    });

    await apply(
      harness,
      preservePlan,
      'action_apply_verified_authority_preserve_01',
      [],
    );

    expect(managedLedger(harness.adapter)).toMatchObject({
      registry: verifiedRegistryIdentity,
      packages: [{
        packageId,
        version: '1.0.0',
        artifactSha256,
        releaseDocumentSha256,
      }],
    });
  });

  it('identifies ordinary entries that a managed Worldbook save cannot preserve', async () => {
    const harness = createHarness();
    const baseline = await capture(harness);
    await apply(harness, plan(baseline.snapshotId), 'action_install_before_extra_entry');
    const [book] = harness.adapter.state.worldbooks;
    const personalRule = { ...entry(), uid: 103, name: 'Personal rule', content: 'Private body' };
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: [{ ...book!, entries: [...book!.entries, personalRule] }],
    };
    const captured = await capture(harness);
    expect(captured.diagnostics).toContainEqual({
      code: 'installation-drift',
      unmanagedWorldbookEntries: { entries: [{ uid: 103, name: 'Personal rule' }], omittedCount: 0 },
    });
    const before = structuredClone(harness.adapter.state.worldbooks);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_unmanaged_worldbook_entry',
      plan: plan(captured.snapshotId, { bodyMode: 'preserve-current' }),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'plan-validation', field: 'plan' },
    });
    expect(harness.adapter.state.worldbooks).toEqual(before);
  });

  it('preserves a locally edited managed Worldbook body during a normal apply', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_preserve_worldbook_install_01',
    );
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, content: 'locally edited Worldbook body' }
            : candidate
        )),
      })),
    };

    const editedSnapshot = await capture(harness);
    await apply(
      harness,
      plan(editedSnapshot.snapshotId, {
        enabled: false,
        bodyMode: 'preserve-current',
      }),
      'action_apply_preserve_worldbook_normal_01',
      [],
    );

    const managedEntry = harness.adapter.state.worldbooks
      .flatMap(({ entries }) => entries)
      .find((candidate) => candidate.name.startsWith('[MOD]'));
    expect(managedEntry).toMatchObject({
      content: 'locally edited Worldbook body',
      enabled: false,
    });
  });

  it('preserves a locally edited managed Regex unless signed restore is explicit', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_preserve_regex_install_01',
    );
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: harness.adapter.state.regexes.map((regex) => ({
        ...regex,
        replaceString: 'locally edited Regex body',
      })),
    };

    const editedSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(editedSnapshot.snapshotId, [0], {
        enabled: false,
        bodyMode: 'preserve-current',
      }),
      'action_apply_preserve_regex_normal_01',
      [],
    );
    expect(harness.adapter.state.regexes[0]).toMatchObject({
      id: managedRegexIds[0],
      enabled: false,
      replaceString: 'locally edited Regex body',
    });
    expect(harness.adapter.regexMutations.at(-1)?.updates).toEqual([
      expect.objectContaining({ kind: 'enabled', enabled: false }),
    ]);

    const restoreSnapshot = await capture(harness);
    const restorePlan = managedRegexPlan(restoreSnapshot.snapshotId, [0]);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_restore_regex_missing_artifact_01',
      plan: restorePlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });

    await apply(
      harness,
      restorePlan,
      'action_apply_restore_regex_signed_01',
      [artifactTransfer(restorePlan)],
    );
    expect(harness.adapter.state.regexes[0]).toMatchObject({
      id: managedRegexIds[0],
      enabled: true,
      replaceString: 'managed-1.0.0-0',
    });
    expect(harness.adapter.regexMutations.at(-1)?.updates).toEqual([
      expect.objectContaining({
        kind: 'content',
        preserveUnknownFields: false,
      }),
    ]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    { type: 'constant', secondary: [] },
    { type: 'vectorized', secondary: ['blue'] },
  ] as const)(
    'keeps the active keywords of a locally edited $type entry through preserve-current apply',
    async ({ type, secondary }) => {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), `action_install_${type}_secondary_01`);
      harness.adapter.state = {
        ...harness.adapter.state,
        worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
          ...worldbook,
          entries: worldbook.entries.map((candidate) => (
            candidate.name.startsWith('[MOD]')
              ? {
                  ...candidate,
                  strategy: { ...candidate.strategy, type, keys: ['red'], keysSecondary: { logic: 'and_any', keys: ['blue'] } },
                }
              : candidate
          )),
        })),
      };
      const snapshot = await capture(harness);
      const replace = vi.spyOn(harness.adapter, 'replaceWorldbook');

      const result = await apply(
        harness,
        plan(snapshot.snapshotId, { bodyMode: 'preserve-current', enabled: false }),
        `action_preserve_${type}_secondary_01`,
        [],
      );

      const expected = {
        enabled: false,
        strategy: { type, keys: ['red'], keysSecondary: { logic: 'and_any', keys: secondary } },
      };
      expect(replace).toHaveBeenCalledTimes(1);
      const submitted = replace.mock.calls[0]![2].find((entry) => entry.name.startsWith('[MOD]'));
      expect(submitted).toMatchObject(expected);
      expect(result.partial).toBe(false);
      const after = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
      const installed = after.worldbookEntries.find(({ managed }) => managed?.kind === 'worldbook');
      expect(installed?.entry).toMatchObject(expected);
    },
  );

  it('reads persistence for previews after an apply finds the session view stale', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_freshness_install_01');
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId, { bodyMode: 'preserve-current' }), []);
    // Previews and runtime refreshes read the session; apply preflight and final readback are durable.
    expect(harness.adapter.readFreshness).toEqual(['session', 'durable', 'durable', 'session']);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]') ? { ...candidate, content: 'changed in persistence' } : candidate
        )),
      })),
    };
    expect(await applyOutdated(harness, prepared.previewId, 'action_apply_freshness_stale_01')).toMatchObject({ reason: 'source-state-changed' });
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale' });

    harness.adapter.readFreshness.length = 0;
    await capture(harness);
    expect(harness.adapter.readFreshness).toEqual(['durable']);
  });

  it('reads persistence for the next preview after a partial apply', async () => {
    const adapter = new FakeAdapter();
    adapter.failRebind = true;
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    await harness.send(applyPreparedMessage(
      (await prepare(harness, plan(snapshot.snapshotId))).previewId,
      'action_apply_freshness_partial_01',
    ));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'partial-apply', partial: true });

    // A write whose reply was lost is stored but not loaded: only persistence shows it.
    adapter.readFreshness.length = 0;
    await capture(harness);
    expect(adapter.readFreshness).toEqual(['durable']);

    // A verified apply ends it.
    adapter.failRebind = false;
    await apply(harness, plan((await capture(harness)).snapshotId, { bodyMode: 'preserve-current' }), 'action_apply_freshness_partial_02', []);
    adapter.readFreshness.length = 0;
    await capture(harness);
    expect(adapter.readFreshness).toEqual(['session']);
  });

  describe('post-apply chat reload', () => {
    it('re-renders the chat once, after verification, when the apply wrote Regexes', async () => {
      const harness = createHarness();
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]));
      const applyMessage = applyPreparedMessage(prepared.previewId, 'action_apply_reload_01');
      harness.adapter.beforeOwnershipScan = () => {
        // Neither preflight nor the final capture runs after a reload.
        expect(harness.adapter.chatReloads).toEqual([]);
      };
      const reloadChat = harness.adapter.reloadChat.bind(harness.adapter);
      harness.adapter.reloadChat = (characterId) => fromAsync(async () => {
        // The last step: the verified result is recorded and published first.
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', actionId: 'action_apply_reload_01' });
        await runPromise(reloadChat(characterId));
      });

      await harness.send(applyMessage);

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', partial: false });
      expect(harness.adapter.calls[0]).toBe('regex');
      expect(harness.adapter.chatReloads).toEqual([harness.adapter.state.characterId]);

      harness.adapter.beforeOwnershipScan = null;
      await harness.send(applyMessage);
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
      expect(harness.adapter.chatReloads).toHaveLength(1);
    });

    it('reloads once for each apply that toggles or removes Regexes', async () => {
      const harness = createHarness();
      let snapshot = await capture(harness);
      await apply(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]), 'action_apply_reload_install_01');
      snapshot = await capture(harness);
      await apply(harness, managedRegexPlan(snapshot.snapshotId, [0, 1], { enabled: false }), 'action_apply_reload_toggle_01');
      snapshot = await capture(harness);
      await apply(harness, removalPlan(snapshot.snapshotId, [packageId]), 'action_apply_reload_remove_01', []);

      expect(harness.adapter.calls.filter((call) => call === 'regex')).toHaveLength(3);
      expect(harness.adapter.chatReloads).toHaveLength(3);
    });

    it('delivers and replays the result without waiting for import, then refreshes once', async () => {
      const harness = createHarness();
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]));
      const message = applyPreparedMessage(prepared.previewId, 'action_apply_import_01');
      const imported = deferred();
      await harness.controller.handle(
        message, event => harness.emitted.push(event), () => Effect.promise(() => imported.promise),
      );
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
      await harness.send(message);
      expect(harness.adapter.chatReloads).toEqual([]);
      harness.controller.acknowledgeResult(message.actionId);
      imported.resolve();
      await vi.waitFor(() => expect(harness.adapter.chatReloads).toEqual([harness.adapter.state.characterId]));
    });

    it.each(['dismiss', 'switch chat', 'invalidate'] as const)(
      'settles the acknowledged Regex refresh on %s before import finishes',
      async (ending) => {
        const harness = createHarness();
        const { controller, adapter } = harness;
        const snapshot = await capture(harness);
        const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]));
        const message = applyPreparedMessage(prepared.previewId, 'action_close_import_01');
        const finished = deferred();
        await controller.handle(message, event => harness.emitted.push(event), signal => Effect.withFiber(fiber => {
          // Wait for the detached refresh to finish even when it should skip repainting.
          fiber.addObserver(() => finished.resolve());
          return Effect.callback<void>(resume => {
            signal.addEventListener('abort', () => resume(Effect.void), { once: true });
          });
        }));
        controller.acknowledgeResult(message.actionId);
        expect(adapter.chatReloads).toEqual([]);
        if (ending === 'switch chat') await controller.handleCharacterChange(() => undefined);
        if (ending !== 'invalidate') controller.onModalDismissed();
        controller.invalidate();
        await finished.promise;
        expect(adapter.chatReloads).toEqual(ending === 'dismiss' ? [adapter.state.characterId] : []);
      },
    );

    it('does not reload a chat the user changed to during the apply', async () => {
      const harness = createHarness();
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]));
      let changed = false;
      harness.adapter.beforeOwnershipScan = () => {
        // The same card's other chat: the session stays valid.
        if (harness.adapter.calls.includes('regex') && !changed) {
          changed = true;
          void harness.controller.handleCharacterChange((event) => harness.emitted.push(event));
        }
      };

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_reload_chat_changed_01'));

      expect(changed).toBe(true);
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', partial: false });
      expect(harness.adapter.chatReloads).toEqual([]);
    });

    it('does not reload when the apply wrote no Regex', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();

      await harness.send(applyMessage('action_apply_reload_none_01'));

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
      expect(adapter.calls).not.toContain('regex');
      expect(adapter.chatReloads).toEqual([]);
    });

    it('does not reload when an apply that wrote Regexes fails', async () => {
      const adapter = new FakeAdapter();
      adapter.failRebind = true;
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]));

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_reload_failed_01'));

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'partial-apply' });
      expect(adapter.calls).toContain('regex');
      expect(adapter.chatReloads).toEqual([]);
    });

    it('keeps the verified result when the reload fails', async () => {
      const harness = createHarness();
      const reloadFailure = new TypeError('reload failed');
      harness.adapter.reloadChatError = reloadFailure;
      const snapshot = await capture(harness);
      const result = await apply(harness, managedRegexPlan(snapshot.snapshotId, [0, 1]), 'action_apply_reload_error_01');
      await vi.waitFor(() => expect(failureReports).toHaveLength(1));

      expect(result).toMatchObject({ type: 'result', partial: false });
      expect(harness.emitted.filter(({ type }) => type === 'failure')).toEqual([]);
      expect(harness.runtimeRefreshes).toHaveLength(1);
      expect(failureReports[0]).toMatchObject({
        operation: 'post-apply chat reload', actionId: 'action_apply_reload_error_01', error: reloadFailure,
      });
      const replayed = harness.emitted.length;
      await harness.send(applyPreparedMessage('unused', 'action_apply_reload_error_01'));
      expect(harness.emitted.slice(replayed)).toEqual([expect.objectContaining({ type: 'result', snapshotId: result.snapshotId })]);
    });
  });

  it('names the final snapshot notices when the final capture is blocked', async () => {
    const { adapter, harness, applyMessage } = await prepareApply();
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: [...book.entries, { ...entry(), uid: 103, name: 'Personal rule', content: 'Private body' }],
        })),
      };
    });

    await harness.send(applyMessage('action_apply_blocked_final_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      evidence: {
        verification: { status: 'mismatch', slot: 'blocked' },
        readback: { status: 'recorded', blocked: { reasons: ['installation-drift'], omittedReasonCount: 0 } },
      },
    });
    const report = failureReports.at(-1);
    expect(report).toMatchObject({ operation: 'prepared apply', diagnostics: { outcome: 'partial' } });
    expect(report?.error).toMatchObject({ slot: 'blocked', blockedReasons: ['installation-drift'] });
    expect(JSON.stringify(report?.error)).not.toContain('Private body');
  });

  it('rejects a managed body change after preparation before the first write', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_preserve_stale_install_01',
    );
    harness.adapter.calls.length = 0;
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId, {
      bodyMode: 'preserve-current',
    });
    const prepared = await prepare(harness, selectedPlan, []);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, content: 'changed after prepare' }
            : candidate
        )),
      })),
    };

    expect(await applyOutdated(harness, prepared.previewId, 'action_apply_preserve_stale_body_01')).toMatchObject({ reason: 'source-state-changed', field: 'worldbook' });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

  it('reloads character eligibility after a legacy install, an opt-out upgrade and a downgrade', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-legacy-character');
    const reload = async () => (await runPromise(readWorkshopTavernRuntimeContent(harness.adapter))).entities;
    const [legacy] = await reload();
    expect(legacy).toMatchObject({ entryId, kind: 'character' });
    expect(legacy).not.toHaveProperty('injection');

    const installed = await capture(harness);
    const upgrade = plan(installed.snapshotId, {
      entryKind: 'character', version: '2.0.0',
      sha256: upgradedArtifactSha256, documentSha256: upgradedReleaseDocumentSha256,
    });
    const target = upgrade.target.packages[0]!;
    target.contentVersion = 3;
    const injection = { beautyRankings: false };
    registerSignedEntry(target.release, entryId, {
      entryId, kind: 'character', defaultEnabled: true,
      content: { displayName: '林雪', worldbook: signedWorldbook(), images: [], injection },
    });
    await apply(harness, upgrade, 'upgrade-character-pools', [artifactTransfer(upgrade)]);
    expect(await reload()).toMatchObject([{ uid: legacy!.uid, version: '2.0.0', injection }]);
    const ledger = harness.adapter.state.worldbooks.flatMap((book) => book.entries)
      .find((entry) => entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
    expect(ledger?.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({ schemaVersion: 4 });

    const updated = await capture(harness);
    const downgrade = characterPlan(updated.snapshotId);
    await apply(harness, downgrade, 'restore-legacy-character', [artifactTransfer(downgrade)]);
    expect(await reload()).toEqual([legacy]);
  });

  it.each(['valid', 'hash-damaged', 'invalid', 'future', 'different-revision', 'other-installation'] as const)(
    'ignores a %s selection sidecar an earlier runtime left on the Ledger and drops it on the next Ledger rewrite',
    async (condition) => {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      await apply(harness, characterPlan(snapshot.snapshotId), 'action_install_before_selection_sidecar');
      const entities = await runPromise(readWorkshopTavernRuntimeContent(adapter));
      expect(entities.entities).toMatchObject([{ entryId, images: [{ url: imageUrl }] }]);
      const ledger = managedLedger(adapter);
      const selection = {
        kind: 'component-selection',
        installationId: condition === 'other-installation' ? '123e4567-e89b-42d3-a456-426614174999' : installationId,
        revision: condition === 'different-revision' ? 999 : ledger.revision,
        planHash: ledger.planHash,
        coreVersion: '5.3.0',
        cardManifestHash: condition === 'hash-damaged' ? 'invalid' : `sha256:${'b'.repeat(64)}`,
        // A legacy selection naming a component would have turned its members on.
        selectedComponentIds: ['daoyuan.regex.workshop_character_injection'],
      };
      adapter.state = { ...adapter.state, worldbooks: adapter.state.worldbooks.map((book) => ({
        ...book, entries: book.entries.map((entry) => entry.name !== WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? entry : {
          ...entry, extra: { ...entry.extra, [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: {
            schemaVersion: condition === 'future' ? 999 : 1,
            data: condition === 'invalid' ? { selectedComponentIds: 'invalid' } : selection,
          } },
        }),
      })) };
      const switches = () => adapter.state.worldbooks.flatMap((book) => book.entries)
        .map(({ uid, enabled }) => ({ uid, enabled }));
      const switchesBefore = switches();

      expect(await runPromise(readWorkshopTavernRuntimeContent(adapter))).toEqual(entities);
      const captured = await capture(harness);
      expect(captured).not.toHaveProperty('componentSelection');
      expect(captured.diagnostics.map(({ code }) => code)).not.toEqual(expect.arrayContaining([
        expect.stringMatching(/^component-selection/u),
      ]));
      expect(captured.diagnostics).not.toContainEqual(expect.objectContaining({ code: 'installation-drift' }));

      // A switch-only apply keeps the Ledger entry as stored, sidecar included.
      await apply(harness, characterPlan(captured.snapshotId, '林雪', 'preserve-current'), 'action_apply_beside_sidecar', []);
      expect(switches()).toEqual(switchesBefore);
      expect(failureReports).toEqual([]);

      // A Ledger rewrite drops the key: no runtime writes a sidecar again.
      const upgradeSnapshot = await capture(harness);
      const upgrade = plan(upgradeSnapshot.snapshotId, {
        entryKind: 'character', version: '2.0.0',
        sha256: upgradedArtifactSha256, documentSha256: upgradedReleaseDocumentSha256,
      });
      registerSignedEntry(upgrade.target.packages[0]!.release, entryId, {
        entryId, kind: 'character', defaultEnabled: true,
        content: { displayName: '林雪', images: [{ url: imageUrl, theme: 'default', tags: [] }], worldbook: signedWorldbook() },
      });
      await apply(harness, upgrade, 'action_rewrite_ledger_after_sidecar', [artifactTransfer(upgrade)]);
      expect(managedLedger(adapter).revision).toBeGreaterThan(ledger.revision);
      expect(managedLedgerExtra(adapter)).not.toHaveProperty(WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY);
    },
  );

  it.each(['renamed', 'missing', 'unreadable'] as const)('keeps verified character images available when package Regex is %s', async (condition) => {
    const harness = createHarness();
    const initial = await capture(harness);
    const characters = characterPlan(initial.snapshotId);
    const regexes = managedRegexPlan(initial.snapshotId, [0]);
    const mixed = currentPlan({ ...characters,
      target: { ...characters.target, packages: [{ ...characters.target.packages[0]!,
        entries: [...characters.target.packages[0]!.entries, ...regexes.target.packages[0]!.entries],
      }] },
    });
    await apply(harness, mixed, 'install-character-and-regex');
    const expected = await runPromise(readWorkshopTavernRuntimeContent(harness.adapter));
    expect(expected.entities).toMatchObject([{ entryId, images: [{ url: imageUrl }] }]);
    if (condition === 'unreadable') {
      harness.adapter.captureCharacterRegexes = () => fromAsync(async () => { throw new Error('Regex unavailable'); });
    } else {
      harness.adapter.state = { ...harness.adapter.state,
        regexes: condition === 'missing' ? [] : harness.adapter.state.regexes.map(regex => ({ ...regex, scriptName: 'My readable filter' })),
      };
    }
    expect(await runPromise(readWorkshopTavernRuntimeContent(harness.adapter))).toEqual(expected);
    if (condition === 'renamed') {
      const updated = await capture(harness);
      expect(updated.diagnostics).toEqual([]);
      expect(updated.regexes[0]?.managed).toMatchObject({ packageId, entryId: managedRegexEntryIds[0] });
      const retained = characterPlan(updated.snapshotId, '林雪', 'preserve-current');
      const retainedRegex = managedRegexPlan(updated.snapshotId, [0], { bodyMode: 'preserve-current', enabled: false });
      const next = { ...retained, target: { ...retained.target, packages: [{ ...retained.target.packages[0]!,
        entries: [...retained.target.packages[0]!.entries, ...retainedRegex.target.packages[0]!.entries],
      }] } };
      await apply(harness, next, 'preserve-renamed-package-regex', []);
      expect(harness.adapter.state.regexes[0]).toMatchObject({ scriptName: 'My readable filter', enabled: false });
      expect(await runPromise(readWorkshopTavernRuntimeContent(harness.adapter))).toEqual(expected);
      const removal = await capture(harness);
      await apply(harness, removalPlan(removal.snapshotId, [packageId]), 'remove-renamed-package-regex', []);
      expect(harness.adapter.state.regexes).toEqual([]);
    }
  });

  it('reads builtin candidates from enabled primary entries and follows managed character switches', async () => {
    const adapter = new FakeAdapter();
    const builtin = { ...entry(), uid: 42, name: '可编辑标题', strategy: { ...entry().strategy, keys: ['自定义关键词'] } };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'Primary', additional: ['Other'] },
      worldbooks: [
        { name: 'Primary', entries: [builtin, { ...builtin, uid: 43, enabled: false }] },
        { name: 'Other', entries: [{ ...builtin, strategy: { ...builtin.strategy, keys: ['无关角色'] } }] },
      ],
    };
    const primaryOnly = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    expect(primaryOnly).toMatchObject({
      entities: [], worldbookNames: ['Primary'],
    });
    // The authored keys stay available when they differ from the title.
    expect(primaryOnly.builtins.get(42)?.primaryKeys).toEqual(['自定义关键词']);

    const harness = createHarness(adapter);
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-before-manual-switch');
    const installed = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    expect(installed.entities).toMatchObject([{ entryId, kind: 'character' }]);
    const projected = projectWorkshopTavernRuntimeContent(harness.runtimeRefreshes.at(-1)!);
    expect(projected).toEqual(installed);
    expect([...projected.builtins.keys()]).toEqual([42]);
    for (const enabled of [false, true]) {
      adapter.state = { ...adapter.state, worldbooks: adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((candidate) => (
          (book.name === 'Primary' && candidate.uid === builtin.uid) || candidate.name.startsWith('[MOD]')
            ? { ...candidate, enabled } : candidate
        )),
      })) };
      const current = await runPromise(readWorkshopTavernRuntimeContent(adapter));
      expect([...current.builtins.keys()]).toEqual(enabled ? [42] : []);
      expect(current.entities).toEqual(enabled ? installed.entities : []);
    }
  });

  it('reads enabled entity images only from valid current ownership', async () => {
    await expect(runPromise(readWorkshopTavernRuntimeContent(new FakeAdapter())))
      .resolves.toMatchObject({ entities: [] });

    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = characterPlan(snapshot.snapshotId);
    await apply(harness, selectedPlan, 'action_apply_character_01');
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? {
                ...candidate,
                strategy: {
                  ...candidate.strategy,
                  keys: ['林雪', '雪女'],
                  keysSecondary: {
                    ...candidate.strategy.keysSecondary,
                    keys: ['不应公开的次要 key'],
                  },
                },
              }
            : candidate
        )),
      })),
      regexes: [{
        ...builtinRegex(9, 'locally edited'),
        id: 'LEGACY-IMPORTED-ID',
        substituteRegex: 2,
      }],
    };

    expect((await runPromise(readWorkshopTavernRuntimeContent(adapter))).entities)
      .toEqual([{
        packageId,
        packageDisplayName: 'Example',
        version: '1.0.0',
        entryId,
        kind: 'character',
        displayName: '林雪',
        primaryKeys: ['林雪', '雪女'],
        worldbookName: `DaoYuan Workshop · ${installationId}`,
        uid: 0,
        images: [{ url: imageUrl, theme: 'default', tags: [] }],
      }]);

    const unchangedSnapshot = await capture(harness);
    await expect(prepare(
      harness,
      characterPlan(unchangedSnapshot.snapshotId, '林雪', 'preserve-current'),
      [],
    )).resolves.toMatchObject({ type: 'prepared' });
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_tampered_01',
      plan: characterPlan(unchangedSnapshot.snapshotId, '伪造姓名'),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });

    const managed = adapter.state.worldbooks[0];
    const ledgerEntryIndex = managed.entries.findIndex(
      ({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
    );
    const ledger = managedLedger(adapter);
    const oldLedgerShape = {
      ...ledger,
      packages: ledger.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => {
          if (entry.kind !== 'character') return entry;
          return {
            entryId: entry.entryId,
            kind: entry.kind,
            displayName: entry.displayName,
          };
        }),
      })),
    };
    adapter.state = {
      ...adapter.state,
      worldbooks: [{
        ...managed,
        entries: managed.entries.map((candidate, index) => (
          index === ledgerEntryIndex
            ? {
                ...candidate,
                extra: {
                  [WORKSHOP_TAVERN_EXTRA_KEY]: {
                    schemaVersion: 1,
                    data: oldLedgerShape,
                  },
                },
              }
            : candidate
        )),
      }],
    };

    await expect(runPromise(readWorkshopTavernRuntimeContent(adapter))).rejects
      .toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
    const oldLedgerSnapshot = await capture(harness);
    const reverifiedPlan = characterPlan(oldLedgerSnapshot.snapshotId);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_old_ledger_01',
      plan: reverifiedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each(['scanOwnership', 'readWorldbook'] as const)('cancels the owned runtime-content request during %s', async (operation) => {
    const cancellation = new AbortController();
    const scope = new AbortController();
    const started = deferred();
    const adapter = new FakeAdapter();
    adapter.state = { ...adapter.state,
      bindings: { primary: 'Primary', additional: [] },
      worldbooks: [{ name: 'Primary', entries: [] }],
    };
    adapter.close = () => scope.abort();
    adapter[operation] = () => fromAsync(() => {
      started.resolve();
      return new Promise<never>((_resolve, reject) => {
        scope.signal.addEventListener('abort', () => {
          reject(new TypeError('scope closed'));
        }, { once: true });
      });
    });

    const read = runPromise(untilAborted(readWorkshopTavernRuntimeContent(adapter), cancellation.signal));
    await started.promise;
    cancellation.abort();

    await expect(read).rejects.toThrow();
    expect(scope.signal.aborted).toBe(true);
  });

  it.each(['ownership', 'primary'] as const)('stops after a cancelled legacy %s read settles late', async (stage) => {
    const harness = createHarness();
    const { adapter } = harness;
    adapter.state = { ...adapter.state,
      bindings: { primary: 'Primary', additional: [] },
      worldbooks: [{ name: 'Primary', entries: [] }],
    };
    const snapshot = await capture(harness);
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-before-runtime-cancellation');
    const scan = await runPromise(adapter.scanOwnership());
    const primary = await runPromise(adapter.readWorldbook('Primary'));
    const readWorldbook = adapter.readWorldbook.bind(adapter);
    const release = deferred();
    const started = deferred();
    const pendingScan = release.promise.then(() => scan);
    const pendingPrimary = release.promise.then(() => primary);
    const requests: string[] = [];
    // FakeAdapter.close is a no-op, as with a bridge that cannot cancel host reads.
    adapter.scanOwnership = () => fromAsync(() => {
      requests.push('ownership');
      if (stage !== 'ownership') return Promise.resolve(scan);
      started.resolve();
      return pendingScan;
    });
    adapter.readWorldbook = (name) => {
      if (stage !== 'primary' || name !== 'Primary') {
        return Effect.suspend(() => {
          requests.push(name);
          return readWorldbook(name);
        });
      }
      return fromAsync(() => {
        requests.push(name);
        started.resolve();
        return pendingPrimary;
      });
    };
    const cancellation = new AbortController();
    const read = runPromise(untilAborted(readWorkshopTavernRuntimeContent(adapter), cancellation.signal));
    await started.promise;
    cancellation.abort();
    await expect(read).rejects.toThrow();

    // The old call can still finish; cancellation must prevent the next content read.
    release.resolve();
    await Promise.all([pendingScan, pendingPrimary]);
    expect(requests).toEqual(stage === 'ownership' ? ['ownership'] : ['ownership', 'Primary']);
  });

  it('does not start host reads for an already-cancelled runtime-content read', async () => {
    const adapter = new FakeAdapter();
    const cancellation = new AbortController();
    cancellation.abort();

    await expect(runPromise(untilAborted(readWorkshopTavernRuntimeContent(adapter), cancellation.signal)))
      .rejects.toThrow();
    expect(adapter.scanCount).toBe(0);
  });

  it('changes an exact primary switch while preserving multiline title annotations and uncontrolled content', async () => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore\nLocal annotation\nAnother annotation line',
      content: 'private primary content',
      extra: { anotherExtension: { preserve: true } },
    };
    const uncontrolledRegex: WorkshopTavernObservedRegexV1 = {
      id: uncontrolledRegexId,
      scriptName: 'User-owned Regex',
      enabled: true,
      findRegex: '/before/gu',
      replaceString: 'after',
      trimStrings: [],
      source: {
        userInput: false,
        aiOutput: true,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: {
        display: true,
        prompt: false,
      },
      runOnEdit: false,
      substituteRegex: 2,
      minDepth: null,
      maxDepth: null,
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: ['Other Addon'] },
      worldbooks: [{
        name: 'User Primary',
        entries: [primaryEntry],
      }, {
        name: 'Other Addon',
        entries: [{
          ...entry(),
          uid: 77,
          name: 'Other addon content',
          content: 'must remain untouched',
        }],
      }],
      regexes: [uncontrolledRegex],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries[0]?.entry).not.toHaveProperty('extra');
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId),
      [{
        sourceId: snapshot.worldbookEntries[0].sourceId,
        enabled: false,
      }],
    );

    await apply(
      harness,
      selectedPlan,
      'action_apply_primary_01',
    );

    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'User Primary',
    )?.entries).toEqual([{ ...primaryEntry, enabled: false }]);
    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'Other Addon',
    )?.entries).toEqual([{
      ...entry(),
      uid: 77,
      name: 'Other addon content',
      content: 'must remain untouched',
    }]);
    expect(adapter.state.regexes).toEqual([uncontrolledRegex]);
    expect(adapter.calls).not.toContain('regex');
  });

  it('captures and applies a primary Worldbook whose titles carry long extension metadata', async () => {
    const adapter = new FakeAdapter();
    const titled = (title: string, length: number) => {
      const prefix = `${title}<!--ACU_SKILL_META_START{"note":"`;
      const suffix = '"}ACU_SKILL_META_END-->';
      return `${prefix}${'注'.repeat(length - prefix.length - suffix.length)}${suffix}`;
    };
    const longEntry = { ...entry(), uid: 261, name: titled('人物详情：辟易川', 1_945) };
    const otherEntry = { ...entry(), uid: 234, name: titled('半步超脱', 1_746) };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [longEntry, otherEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries.map(({ entry: captured }) => captured.name))
      .toEqual([longEntry.name, otherEntry.name]);

    await apply(
      harness,
      withPrimarySwitches(plan(snapshot.snapshotId), [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }]),
      'action_apply_long_primary_title_01',
    );

    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'User Primary',
    )?.entries).toEqual([{ ...longEntry, enabled: false }, otherEntry]);
  });

  it('keeps primary title annotations edited after preparation while applying the switch', async () => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore\nLocal annotation\nAnother annotation line',
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [primaryEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    const changedEntry = {
      ...primaryEntry,
      name: 'User-owned primary lore\nUpdated annotation\nAnother annotation line',
    };
    adapter.state = {
      ...adapter.state,
      worldbooks: [{ name: 'User Primary', entries: [changedEntry] }],
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_primary_annotation_drift_01'));

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([{ ...changedEntry, enabled: false }]);
  });

  it('treats a primary Worldbook disappearing at the owner boundary as stale', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{
        name: 'User Primary',
        entries: [{ ...entry(), uid: 41, name: 'Local entry' }],
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.beforeWorldbookSwitch = () => {
      adapter.beforeWorldbookSwitch = null;
      adapter.state = { ...adapter.state, worldbooks: [] };
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_primary_owner_missing_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual(['worldbook-switch:User Primary']);
    expect(adapter.state.worldbooks).toEqual([]);
    expect(failureReports).toEqual([]);
  });

  it.each(['replace', 'enabled'] as const)('reports a legacy Worldbook %s owner read failure without claiming a partial apply', async (mutation) => {
    const adapter = new FakeAdapter();
    if (mutation === 'enabled') {
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: 'Local entry' }] }],
      };
    }
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = mutation === 'replace' ? plan(snapshot.snapshotId) : withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{ sourceId: snapshot.worldbookEntries[0]!.sourceId, enabled: false }],
    );
    const prepared = await prepare(harness, selectedPlan, mutation === 'replace' ? undefined : []);
    const original = new Error('Worldbook network disconnected');
    const write = vi.fn();
    const bridge = createWorkshopTavernOwnerBridge({
      document,
      fetch: async () => { throw original; },
      getCurrentCharacterId() {}, getCurrentCharacterName() {}, getCharWorldbookNames() {},
      setCurrentCharLorebooks() {}, eventOn() {}, eventRemoveListener() {},
      createOrReplaceWorldbook: write,
      SillyTavern: { getContext: () => ({
        getRequestHeaders: () => ({}), getOneCharacter() {}, selectCharacterById() {},
        reloadCurrentChat() {}, saveSettingsDebounced() {}, saveWorldInfo: write, reloadWorldInfoEditor() {},
      }) },
    } as unknown as Window);
    const owner = createSillyTavernWorkshopAdapter({ ...bridge, applyWorldbookWrites: undefined });
    adapter.replaceWorldbook = (...args) => owner.replaceWorldbook(...args);
    adapter.setWorldbookEntriesEnabled = (...args) => owner.setWorldbookEntriesEnabled(...args);
    const actionId = `action_worldbook_${mutation}_read_failure`;
    await harness.send(applyPreparedMessage(prepared.previewId, actionId));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'write-failed', partial: false,
      diagnostic: { stage: 'apply-preflight', field: 'worldbook-entry', reason: 'host-request-failed' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      actionId,
      reason: 'host-request-failed',
      error: expect.objectContaining({
        submission: 'not-submitted',
        cause: expect.objectContaining({ cause: expect.objectContaining({ cause: original }) }),
      }),
      evidence: expect.objectContaining({ submission: 'not-submitted' }),
      diagnostics: expect.objectContaining({ partial: false }),
    }));
    expect(write).not.toHaveBeenCalled();
    expect(adapter.calls).toEqual([]);
  });

  it('changes one exact ordinary built-in Regex without touching its neighbors', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    const unrelated = builtinRegex(1, 'unrelated');
    adapter.state = { ...adapter.state, regexes: [unrelated, target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_ordinary_regex_01',
      [],
    );

    expect(result.sourceSnapshotId).toBe(snapshot.snapshotId);
    expect(result.snapshotId).not.toBe(snapshot.snapshotId);
    expect(decodeWorkshopTavernSnapshotBytes(result.snapshotBytes).snapshotId)
      .toBe(result.snapshotId);
    expect(adapter.state.regexes).toEqual([
      unrelated,
      { ...target, enabled: false },
    ]);
    expect(adapter.calls.filter((call) => call === 'regex')).toHaveLength(1);
  });

  it('rejects ordinary Regex drift after prepare before the first mutation', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.state = {
      ...adapter.state,
      regexes: [{ ...target, enabled: false }],
    };

    expect(await applyOutdated(harness, prepared.previewId, 'action_apply_ordinary_drift_01')).toMatchObject({ reason: 'source-state-changed', field: 'character-regex' });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
  });

  it('assigns one stable managed identity when a signed Regex ID is already local', async () => {
    const adapter = new FakeAdapter();
    const createRegexId = regexIdSource(remappedRegexId);
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(0, 'private-local-content'),
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
      }],
    };
    const harness = createHarness(adapter, { createRegexId });
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    await apply(
      harness,
      selectedPlan,
      'action_apply_managed_collision_01',
    );

    expect(adapter.state.regexes).toHaveLength(2);
    expect(adapter.state.regexes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
        replaceString: 'private-local-content',
      }),
      expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }),
    ]));
    expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
      kind: 'regex',
      regexId: remappedRegexId,
    });

    const reread = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(reread.snapshotId, [0]),
      'action_apply_managed_collision_again_01',
    );
    expect(adapter.state.regexes).toHaveLength(2);
    expect(adapter.state.regexes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
        replaceString: 'private-local-content',
      }),
      expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }),
    ]));
  });

  describe('interrupted managed Regex recovery', () => {
    const recoveryRegexId = '123e4567-e89b-42d3-a456-426614174098';
    const userCollision = {
      ...builtinRegex(0, 'private-local-content'),
      id: managedRegexIds[0],
      scriptName: 'User-owned collision',
    };

    async function installAfterCollision() {
      const adapter = new FakeAdapter();
      adapter.state = { ...adapter.state, regexes: [userCollision] };
      const createRegexId = regexIdSource(remappedRegexId);
      const installer = createHarness(adapter, { createRegexId });
      const snapshot = await capture(installer);
      await apply(
        installer,
        managedRegexPlan(snapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_install_01',
      );
      expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
        regexId: remappedRegexId,
      });
      return { adapter, createRegexId, installer };
    }

    async function applyUntilLedgerWrite(
      harness: ReturnType<typeof createHarness>,
      selectedPlan: WorkshopTavernApplyPlan,
      actionId: string,
    ) {
      const prepared = await prepare(harness, selectedPlan);
      harness.adapter.beforeWorldbookReplacement = () => {
        harness.adapter.beforeWorldbookReplacement = null;
        throw new Error('fixture managed Worldbook write failure');
      };
      await harness.send(applyPreparedMessage(prepared.previewId, actionId));
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
      });
    }

    it('restores an interrupted Uninstall under the ledger Regex ID', async () => {
        const { adapter, createRegexId, installer } = await installAfterCollision();
      const uninstallSnapshot = await capture(installer);
      await applyUntilLedgerWrite(
        installer,
        removalPlan(uninstallSnapshot.snapshotId, [packageId]),
        'action_apply_interrupted_regex_uninstall_01',
      );
      expect(adapter.state.regexes.map(({ id }) => id)).toEqual([managedRegexIds[0]]);

      const recovering = createHarness(adapter, { createRegexId });
      const recoverySnapshot = await capture(recovering);
      expect(recoverySnapshot.diagnostics).toContainEqual({
        code: 'installation-recovery-required',
      });
      await applyUntilLedgerWrite(
        recovering,
        managedRegexPlan(recoverySnapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_restore_01',
      );
      expect(adapter.state.regexes).toContainEqual(expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }));
      expect(managedLedger(adapter)).toMatchObject({
        revision: 1,
        packages: [{ entries: [{ regexId: remappedRegexId }] }],
      });

      const resumed = createHarness(adapter, { createRegexId });
      const resumedSnapshot = await capture(resumed);
      await apply(
        resumed,
        managedRegexPlan(resumedSnapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_resume_01',
      );
      expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
        regexId: remappedRegexId,
      });
      const uninstalled = await capture(resumed);
      expect(uninstalled.diagnostics).not.toContainEqual({
        code: 'installation-recovery-required',
      });
      await apply(
        resumed,
        removalPlan(uninstalled.snapshotId, [packageId]),
        'action_apply_interrupted_regex_uninstall_02',
      );
      expect(adapter.state.regexes).toEqual([userCollision]);
      expect(reportedOperations()).toContain('prepared apply');
    });

    function divergeFromLedger(adapter: FakeAdapter) {
      // An earlier Controller restored the absent Regex under a fresh ID and
      // then failed before its Ledger write.
      adapter.state = {
        ...adapter.state,
        regexes: adapter.state.regexes.map((regex) => (
          regex.id === remappedRegexId ? { ...regex, id: recoveryRegexId } : regex
        )),
      };
    }

    it('records a Regex left under an unrecorded ID on signed restore', async () => {
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      expect(snapshot.diagnostics).toContainEqual({
        code: 'installation-recovery-required',
      });

      await apply(
        restarted,
        managedRegexPlan(snapshot.snapshotId, [0]),
        'action_apply_diverged_regex_restore_01',
      );

      expect(adapter.state.regexes).toEqual([
        userCollision,
        expect.objectContaining({
          id: recoveryRegexId,
          scriptName: managedRegexMarker(0),
        }),
      ]);
      expect(managedLedger(adapter)).toMatchObject({
        revision: 2,
        packages: [{ entries: [{ regexId: recoveryRegexId }] }],
      });
      expect((await capture(restarted)).diagnostics).not.toContainEqual({
        code: 'installation-recovery-required',
      });
    });

    function uninstallPlan(snapshotId: string, withEvidence: boolean) {
      const recovery = managedRegexPlan(snapshotId, [0]);
      return currentPlan({
        ...recovery,
        evidence: withEvidence ? recovery.evidence : [],
        target: { ...recovery.target, packages: [] },
      });
    }

    it('uninstalls a signed Regex left under an unrecorded ID', async () => {
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);

      await apply(
        restarted,
        uninstallPlan(snapshot.snapshotId, true),
        'action_apply_diverged_regex_uninstall_01',
      );

      expect(adapter.state.regexes).toEqual([userCollision]);
      expect(managedLedger(adapter).packages).toEqual([]);
    });

    it.each(['uninstall-without-evidence', 'edited-stand-in'] as const)(
      'does not adopt an unrecorded Regex for %s',
      async (variant) => {
            const { adapter, createRegexId } = await installAfterCollision();
        divergeFromLedger(adapter);
        if (variant === 'edited-stand-in') {
          adapter.state = {
            ...adapter.state,
            regexes: adapter.state.regexes.map((regex) => (
              regex.id === recoveryRegexId
                ? { ...regex, replaceString: 'edited after the split' }
                : regex
            )),
          };
        }
        const restarted = createHarness(adapter, { createRegexId });
        const snapshot = await capture(restarted);
        expect(snapshot.diagnostics).toContainEqual({
          code: 'installation-recovery-required',
        });
        const mutationCount = adapter.regexMutations.length;

        await expect(prepare(
          restarted,
          variant === 'uninstall-without-evidence'
            ? uninstallPlan(snapshot.snapshotId, false)
            : managedRegexPlan(snapshot.snapshotId, [0]),
        )).rejects.toThrow('verification-failed/target-materialization/regexes');
        expect(restarted.emitted.at(-1)).toMatchObject({
          diagnostic: {
            reason: 'source-regex-ledger-id-absent',
            packageId,
            entryId: managedRegexEntryIds[0],
          },
        });
        expect(adapter.regexMutations).toHaveLength(mutationCount);
        expect(reportedOperations()).toContain('apply preparation');
      },
    );

    it.each([
      ['unique signed marker Regex', false],
      ['edited body', true],
    ] as const)('follows the shared vector: %s', async (name, edited) => {
      const vector = workshopTavernUnrecordedLedgerRegexVectorsV1.find(
        (candidate) => candidate.name === name,
      );
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      adapter.state = {
        ...adapter.state,
        regexes: adapter.state.regexes.map((regex) => (
          edited && regex.id === recoveryRegexId
            ? { ...regex, replaceString: 'edited after the split' }
            : regex
        )),
      };
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      const plan = managedRegexPlan(snapshot.snapshotId, [0]);

      if (vector?.expected.status === 'stand-in') {
        await apply(restarted, plan, 'action_apply_vector_stand_in_01');
        expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
          regexId: recoveryRegexId,
        });
        return;
      }
      expect(vector?.expected.status).toBe('rejected');
        await expect(prepare(restarted, plan))
        .rejects.toThrow('verification-failed/target-materialization/regexes');
      expect(restarted.emitted.at(-1)).toMatchObject({
        diagnostic: {
          reason: 'source-regex-ledger-id-absent',
          packageId,
          entryId: managedRegexEntryIds[0],
        },
      });
      expect(reportedOperations()).toContain('apply preparation');
    });

    it('does not preserve a Regex left under an unrecorded ID', async () => {
        expect(workshopTavernPreservedLedgerRegexVectorsV1.find(
        ({ name }) => name === 'another Regex preserved',
      )?.expected).toBe(false);
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      const mutationCount = adapter.regexMutations.length;
      const recoveryPosition = adapter.state.regexes.findIndex(({ id }) => id === recoveryRegexId) + 1;

      await expect(prepare(
        restarted,
        managedRegexPlan(snapshot.snapshotId, [0], {
          bodyMode: 'preserve-current',
        }),
      )).rejects.toThrow('verification-failed/target-materialization/regexes');
      expect(restarted.emitted.at(-1)).toMatchObject({
        diagnostic: {
          reason: 'preserved-regex-ledger-mismatch',
          packageId,
          entryId: managedRegexEntryIds[0],
        },
      });
      expect(adapter.regexMutations).toHaveLength(mutationCount);
      // Ledger A (reassigned at install) against character Regex B; the user
      // Regex holding the signed ID is not part of the comparison.
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'apply preparation',
        actionId: expect.any(String),
        reason: 'preserved-regex-ledger-mismatch',
        error: expect.objectContaining({
          evidence: {
            kind: 'regex-identity',
            check: 'ledger-recorded-regex-id',
            scope: 'character',
            recordedRegexId: remappedRegexId,
            comparedRegexId: recoveryRegexId,
            observed: [{ position: recoveryPosition, id: recoveryRegexId, enabled: true }],
            omittedObservedCount: 0,
          },
        }),
        diagnostics: expect.objectContaining({
          focusRegexIds: [remappedRegexId, recoveryRegexId],
          ledger: expect.objectContaining({ status: 'read', packageCount: 1 }),
        }),
      }));
    });
  });

  describe('unmanaged marker Worldbook source', () => {
    // Installs the Worldbook release, then leaves its entry under its marker
    // without an identity while the Ledger no longer records the release.
    async function unmanagedMarkerWorldbook(
      change: (entry: WorkshopTavernHostWorldbookEntry) => WorkshopTavernHostWorldbookEntry,
    ) {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_apply_marker_worldbook_01');
      const { adapter } = harness;
      const ledger = managedLedger(adapter);
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => ({
          ...worldbook,
          entries: worldbook.entries.map((current) => {
            if (current.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME) {
              return createWorkshopTavernControlEntry(
                'ledger',
                current.uid,
                { ...ledger, packages: [] },
              );
            }
            if (current.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME) return current;
            const { extra: _extra, ...observed } = current;
            return change({ ...observed, name: entry().name });
          }),
        })),
      };
      const snapshot = await capture(harness);
      const signedPlan = plan(snapshot.snapshotId);
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_unmanaged_marker_worldbook_01',
        plan: {
          ...plan(snapshot.snapshotId, { installed: false }),
          evidence: signedPlan.evidence,
          source: {
            ...signedPlan.source,
            packages: [{
              release: planRelease(signedPlan.evidence[0]!),
              contentVersion: 1,
              entries: [{ entryId, kind: 'worldbook', enabled: true }],
            }],
          },
        },
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [artifactTransfer(signedPlan)],
      });
      return harness.emitted.at(-1);
    }

    it.each([
      ['exact marker Worldbook entry', (current: WorkshopTavernHostWorldbookEntry) => current],
      ['edited marker Worldbook entry', (current: WorkshopTavernHostWorldbookEntry) => ({
        ...current,
        content: 'locally changed content',
      })],
    ] as const)('follows the shared vector: %s', async (name, change) => {
        const vector = workshopTavernMarkerSourceVectorsV1.find(
        (candidate) => candidate.name === name,
      );
      const emitted = await unmanagedMarkerWorldbook(change);

      expect(emitted).toMatchObject(vector?.expected.status === 'exact'
        ? { type: 'prepared' }
        : {
            type: 'failure',
            code: 'verification-failed',
            diagnostic: {
              stage: 'target-materialization',
              field: 'worldbook',
              reason: 'source-marker-worldbook-mismatch',
              packageId,
              entryId,
            },
          });
      if (name === 'edited marker Worldbook entry') {
        expect(reportedOperations()).toContain('apply preparation');
      } else expect(failureReports).toEqual([]);
    });
  });

  it('adopts one exact signed marker Regex without duplicating local content', async () => {
    expect(workshopTavernMarkerSourceVectorsV1.find(
      ({ name }) => name === 'exact marker Regex',
    )?.expected).toMatchObject({ status: 'exact' });
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter, { createRegexId: regexIdSource() });
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0], {
      enabled: false,
    });

    await apply(
      harness,
      selectedPlan,
      'action_apply_exact_marker_adoption_01',
    );

    expect(adapter.state.regexes).toEqual([{
      ...existing,
      enabled: false,
    }]);
    expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
      kind: 'regex',
      regexId: uncontrolledRegexId,
    });

    const reread = await capture(harness);
    const prepared = await prepare(harness, managedRegexPlan(reread.snapshotId, [0], {
      bodyMode: 'preserve-current',
      enabled: false,
    }), []);
    const edited = { ...existing, enabled: false, replaceString: 'Edited after preparation' };
    adapter.state = { ...adapter.state, regexes: [edited] };
    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_adopted_marker_again_01'));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(adapter.state.regexes).toEqual([edited]);
  });

  it('removes one exact signed unmanaged marker Regex and reapplies cleanly', async () => {
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const signedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    const emptyTarget = plan(snapshot.snapshotId, { installed: false });
    const selectedPlan = currentPlan({
      ...emptyTarget,
      evidence: signedPlan.evidence,
      source: {
        ...emptyTarget.source,
        packages: signedPlan.source.packages,
      },
    });

    await apply(
      harness,
      selectedPlan,
      'action_apply_unmanaged_marker_removal_01',
      [artifactTransfer(signedPlan)],
    );

    expect(adapter.state.regexes).toEqual([]);
    expect(managedLedger(adapter).packages).toEqual([]);

    const reread = await capture(harness);
    await apply(
      harness,
      plan(reread.snapshotId, { installed: false }),
      'action_apply_after_unmanaged_marker_removal_01',
      [],
    );
    expect(adapter.state.regexes).toEqual([]);
    expect(managedLedger(adapter).revision).toBe(1);
  });

  it('rejects an uncovered unmanaged marker Regex before any write', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...adoptableRegex(),
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_uncovered_marker_01',
      plan: plan(snapshot.snapshotId, { installed: false }),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-uncovered',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('rejects a tampered unmanaged marker Regex before any write', async () => {
    expect(workshopTavernMarkerSourceVectorsV1.find(
      ({ name }) => name === 'edited marker Regex',
    )?.expected).toEqual({ status: 'rejected', reason: 'marker-source-not-signed' });
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...adoptableRegex(),
        replaceString: 'locally changed body',
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const signedPlan = managedRegexPlan(snapshot.snapshotId, [0]);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_tampered_unmanaged_marker_01',
      plan: {
        ...plan(snapshot.snapshotId, { installed: false }),
        evidence: signedPlan.evidence,
        source: signedPlan.source,
      },
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(signedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-mismatch',
        packageId: 'mod:publisher.example',
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    ['removed', (_existing: WorkshopTavernObservedRegexV1) => []],
    ['changed', (existing: WorkshopTavernObservedRegexV1) => [{
      ...existing,
      enabled: !existing.enabled,
    }]],
  ])('rejects an adopted signed marker Regex that is %s after prepare', async (
    _change,
    changeRegexes,
  ) => {
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter, { createRegexId: regexIdSource() });
    const snapshot = await capture(harness);
    const prepared = await prepare(
      harness,
      managedRegexPlan(snapshot.snapshotId, [0], { enabled: false }),
    );
    adapter.state = {
      ...adapter.state,
      regexes: changeRegexes(existing),
    };

    expect(await applyOutdated(harness, prepared.previewId, `action_apply_stale_marker_${_change}_01`)).toMatchObject({ reason: 'source-state-changed', field: 'regexes' });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual(changeRegexes(existing));
  });

  it('rejects a local ownership-marker collision before creating a managed Regex', async () => {
    const adapter = new FakeAdapter();
    const marker = managedRegexMarker(0);
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(0, 'private-local-content'),
        id: uncontrolledRegexId,
        scriptName: marker,
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_managed_marker_collision_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-mismatch',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([expect.objectContaining({
      id: uncontrolledRegexId,
      scriptName: marker,
      replaceString: 'private-local-content',
    })]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('rejects an ambiguous primary UID before a Regex mutation', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{
        name: 'User Primary',
        entries: [
          { ...entry(), uid: 41, name: 'First local entry' },
          { ...entry(), uid: 41, name: 'Duplicate local entry' },
        ],
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      managedRegexPlan(snapshot.snapshotId, [0]),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_ambiguous_primary_uid_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'target-materialization', field: 'plan' },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    {
      label: 'the active Regex preset',
      mutate: (adapter: FakeAdapter) => {
        adapter.state = {
          ...adapter.state,
          environment: {
            ...adapter.state.environment,
            regexExecution: {
              extensionEnabled: true,
              characterAllowed: true,
              activePreset: { apiId: 'other-preset', name: 'Another preset', allowed: true },
            },
          },
        };
      },
    },
    {
      label: 'capture coverage',
      mutate: (adapter: FakeAdapter) => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        adapter.failGlobalRegex = true;
      },
    },
    {
      label: 'external Regex inventory',
      mutate: (adapter: FakeAdapter) => {
        adapter.state = {
          ...adapter.state,
          externalRegexes: [externalLocator('preset', 1, uncontrolledRegexId, 'external')],
        };
      },
    },
    {
      label: 'unreadable external Regex',
      before: (adapter: FakeAdapter) => {
        adapter.state = { ...adapter.state, unusableItems: [unreadableGlobalRegex('third-party')] };
      },
      mutate: (adapter: FakeAdapter) => {
        adapter.state = { ...adapter.state, unusableItems: [unreadableGlobalRegex(uncontrolledRegexId)] };
      },
    },
  ])('allows a Worldbook apply when only $label changes', async ({ before, mutate }) => {
    const adapter = new FakeAdapter();
    before?.(adapter);
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    mutate(adapter);

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_stale_admission_01'));

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(managedLedger(adapter).packages).toHaveLength(1);
  });

  it.each([false, true])('keeps Regex submission evidence (submitted=%s)', async (submitted) => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    ), []);
    const hostAdapter = createSillyTavernWorkshopAdapter({
      createOrReplaceWorldbook() {}, getCurrentCharacterId() {},
      getCurrentCharacterName() {}, getWorldbookNames() {}, getCharWorldbookNames() {},
      getWorldbook() {}, readWorkshopWorldbookSnapshot() {},
      captureWorkshopCharacterRegexes() {}, captureWorkshopRegexExecution() {},
      getWorkshopGlobalRegexes() {}, getWorkshopPresetRegexes() {},
      setWorkshopWorldbookEntriesEnabled() {}, rebindWorkshopCharacterWorldbooks() {},
      mutateWorkshopCharacterRegexes() {
        throw Object.assign(new Error('private read failure'), submitted ? {} : {
          owner: 'daoyuan-workshop-tavern-owner',
          code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
        });
      },
    });
    adapter.mutateCharacterRegexes = mutation => hostAdapter.mutateCharacterRegexes(mutation);
    await harness.send(applyPreparedMessage(prepared.previewId, 'action_regex_submission_01'));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure',
      code: submitted ? 'partial-apply' : 'write-failed', partial: submitted,
      diagnostic: { stage: submitted ? 'apply-write' : 'apply-preflight', field: 'regexes' } });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_regex_submission_01',
      error: expect.any(Error),
    }));
    expect(adapter.state.regexes).toEqual([target]);
  });

  it.each(['duplicate-binding', 'missing-ledger', 'invalid-ledger', 'character-mismatch',
    'installation-mismatch', 'name-mismatch'] as const)(
    'retains the reason and local evidence for %s without allowing writes', async failure => {
        const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_refusal_01');
      const scan = await runPromise(adapter.scanOwnership());
      const worldbook = scan.ownershipWorldbooks[0]!;
      const binding = worldbook.controls.find(value => value.kind === 'binding')!;
      const ledger = worldbook.controls.find(value => value.kind === 'ledger')!;
      if (binding.status !== 'valid' || ledger.status !== 'valid') throw new Error('Expected installed controls');
      const controls = failure === 'duplicate-binding' ? [binding, binding, ledger]
        : failure === 'missing-ledger' ? [binding]
          : failure === 'invalid-ledger' ? [binding, { ...ledger, entry: {
            ...ledger.entry, extra: {}, content: 'private damaged ledger',
          } }] : [binding, ledger];
      const renamed = failure === 'name-mismatch';
      const mismatch = failure === 'character-mismatch' || failure === 'installation-mismatch';
      if (mismatch) {
        const record = binding.entry.extra![WORKSHOP_TAVERN_EXTRA_KEY] as {
          data: { characterId: string; installationId: string };
        };
        if (failure === 'character-mismatch') record.data.characterId = 'other.png';
        else record.data.installationId = '223e4567-e89b-42d3-a456-426614174000';
      }
      adapter.scanOwnership = () => fromAsync(async () => ({ ...scan,
        bindings: renamed ? { primary: null, additional: [] } : scan.bindings,
        ownershipWorldbooks: [{ ...worldbook, name: renamed ? '改名世界书' : worldbook.name, controls }],
      }));
      adapter.calls.length = 0;
      const snapshot = await capture(harness);
      const expectedReason = failure === 'duplicate-binding' ? 'binding-count'
        : failure === 'missing-ledger' ? 'ledger-count' : failure;
      expect(snapshot.diagnostics).toContainEqual(expect.objectContaining({
        code: 'ownership-ambiguous', ownership: expect.objectContaining({
          candidates: [expect.objectContaining({ reasons: expect.arrayContaining([expectedReason]) })],
        }),
      }));
      await expect(prepare(harness, plan(snapshot.snapshotId))).rejects.toThrow('Expected prepared');
      expect(adapter.calls).toEqual([]);
      expect(JSON.stringify(snapshot.diagnostics)).not.toContain('private damaged ledger');
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it('retains bounded candidates when duplicate installations cannot be selected', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_evidence_01');
    const installed = adapter.state.worldbooks[0]!;
    const names = Array.from({ length: 20 }, (_, i) => `${i}-${'长'.repeat(200)}`);
    adapter.state = { ...adapter.state,
      bindings: { ...adapter.state.bindings, additional: names },
      worldbooks: names.map(name => ({ ...installed, name })),
    };
    const snapshot = await capture(harness);
    expect(snapshot.installation).toBeNull();
    const diagnostic = snapshot.diagnostics.find(value => value.code === 'ownership-ambiguous');
    expect(diagnostic).toMatchObject({ ownership: {
      omittedCandidateCount: 4,
      candidates: Array.from({ length: 16 }, () => expect.objectContaining({
        nameTruncated: true, bound: true, bindingCount: 1, ledgerCount: 1,
        characterMatches: true, installationMatches: true,
        reasons: ['multiple-candidates'],
      })),
    } });
    expect(JSON.stringify(diagnostic)).not.toContain('managed content');
    expect(JSON.stringify(diagnostic)).not.toContain(installationId);
  });

  it.each(['edited Regex', 'switched character', 'colliding marker'] as const)(
    'reports a stale write and retains the host state after a concurrent %s',
    async (change) => {
      const adapter = new FakeAdapter();
      const target = builtinRegex(0, 'ordinary-target');
      const edited = { ...target, findRegex: '/owner-race/gu' };
      const collision = { ...target, id: uncontrolledRegexId, findRegex: '/local-collision/gu' };
      const expected = change === 'edited Regex' ? [edited]
        : change === 'colliding marker' ? [target, collision] : [target];
      adapter.state = { ...adapter.state, regexes: [target] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, withCardRegexes(
        plan(snapshot.snapshotId, { installed: false }), [ordinaryRegexChange(snapshot, target, false)],
      ), []);
      adapter.beforeRegexMutation = () => {
        adapter.beforeRegexMutation = null;
        if (change === 'switched character') adapter.sessionIndex = 2;
        else adapter.state = { ...adapter.state, regexes: structuredClone(expected) };
      };

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_owner_race'));
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
      expect(adapter.state.regexes).toEqual(expected);
      expect(adapter.calls).toEqual(['regex']);
    },
  );

  it('applies the signed managed Regex order during an upgrade', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(initialSnapshot.snapshotId, [0, 1]),
      'action_apply_managed_order_initial_01',
    );
    expect(adapter.state.regexes.map(({ id }) => id)).toEqual([
      managedRegexIds[0],
      managedRegexIds[1],
    ]);

    const upgradeSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(upgradeSnapshot.snapshotId, [1, 0], {
        version: '1.1.0',
        sha256: upgradedArtifactSha256,
        documentSha256: upgradedReleaseDocumentSha256,
      }),
      'action_apply_managed_order_upgrade_01',
    );
    expect(adapter.state.regexes.map(({ id }) => id)).toEqual([
      managedRegexIds[1],
      managedRegexIds[0],
    ]);
  });

  it('re-prepares a verified split release and converges it after a partial upgrade', async () => {
    const adapter = new FakeAdapter();
    const initial = createHarness(adapter);
    const initialSnapshot = await capture(initial);
    await apply(
      initial,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_split_recovery_initial_01',
    );

    const upgradeSnapshot = await capture(initial);
    const upgradePlan = managedRegexPlan(upgradeSnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    const prepared = await prepare(initial, upgradePlan);
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      throw new Error('fixture managed Worldbook response lost');
    };
    await initial.send(applyPreparedMessage(prepared.previewId, 'action_apply_split_recovery_partial_01'));
    expect(initial.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      // The requested upgrade and the write outcome are independent.
      evidence: {
        changes: { kind: 'apply', added: 0, removed: 0, updated: 1 },
        persistence: {
          status: 'recorded',
          completion: 'partial-unknown',
          writes: [
            { target: 'character-regexes', outcome: 'confirmed' },
            { target: 'managed-worldbook', outcome: 'unknown' },
          ],
          omittedWriteCount: 0,
        },
        verification: { status: 'not-reached' },
        ledger: { status: 'read', revision: 1 },
      },
    });
    // The Regex write was confirmed; the lost Worldbook response leaves its
    // completion unknown rather than implying nothing was written.
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.any(Error),
      actionId: 'action_apply_split_recovery_partial_01',
      diagnostics: expect.objectContaining({
        persistence: {
          status: 'recorded',
          completion: 'partial-unknown',
          confirmedWriteCount: 1,
          omittedWriteCount: 0,
          writes: [
            { target: 'character-regexes', outcome: 'confirmed', elapsedMs: expect.any(Number) },
            { target: 'managed-worldbook', outcome: 'unknown', elapsedMs: expect.any(Number) },
          ],
        },
        verification: { status: 'not-reached' },
      }),
    }));
    expect(managedLedger(adapter)).toMatchObject({
      revision: 1,
      packages: [{ version: '1.0.0' }],
    });
    expect(adapter.state.regexes[0]?.scriptName).toBe(
      managedRegexMarker(0, '1.1.0', upgradedArtifactSha256),
    );

    adapter.calls.length = 0;
    const restarted = createHarness(adapter);
    const recoverySnapshot = await capture(restarted);
    expect(recoverySnapshot.diagnostics).toContainEqual({
      code: 'installation-recovery-required',
    });
    expect(recoverySnapshot.installation).toMatchObject({
      revision: 1,
      packages: [{ version: '1.0.0' }],
    });
    const recoveryPlan = managedRegexPlan(recoverySnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(
      restarted,
      recoveryPlan,
      'action_apply_split_recovery_converge_01',
    );

    expect(managedLedger(adapter)).toMatchObject({
      revision: 2,
      packages: [{ version: '1.1.0' }],
    });
    expect(adapter.state.regexes).toHaveLength(1);
  });

  it.each(['content', 'order'] as const)(
    'rejects managed Regex %s drift outside the prepared target',
    async (tamperKind) => {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0, 1]);
      const prepared = await prepare(harness, selectedPlan);
      tamperBeforeFinalCapture(adapter, () => {
        adapter.state = {
          ...adapter.state,
          regexes: tamperKind === 'order'
            ? [...adapter.state.regexes].reverse()
            : adapter.state.regexes.map((regex, index) => (
                index === 0
                  ? { ...regex, replaceString: 'concurrent local edit' }
                  : regex
              )),
        };
      });

      await harness.send(applyPreparedMessage(prepared.previewId, `action_apply_final_regex_${tamperKind}_01`));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'regexes',
          reason: 'readback-mismatch',
        },
      });
      expect(failureReports).toContainEqual(expect.objectContaining({
        traceId: `action_apply_final_regex_${tamperKind}_01`,
        error: expect.objectContaining({
          name: 'WorkshopTavernApplyReadbackMismatchError',
          slot: 'workshop-regexes',
        }),
      }));
    },
  );

  it('classifies a missing Card Regex target during final readback', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    ), []);
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = { ...adapter.state, regexes: [] };
    });

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_final_regex_missing_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-final-verification', field: 'character-regex', reason: 'readback-unreadable' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_apply_final_regex_missing_01',
      error: expect.objectContaining({ message: expect.stringContaining('card-regexes') }),
    }));
  });

  it.each(['content', 'missing'] as const)('detects primary Worldbook %s drift during final readback', async (change) => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore',
      content: 'private primary content',
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [primaryEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan);
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === 'User Primary'
            ? {
                ...worldbook,
                entries: change === 'missing' ? [] : worldbook.entries.map((candidate) => (
                  candidate.uid === primaryEntry.uid
                    ? { ...candidate, content: 'concurrent local edit' }
                    : candidate
                )),
              }
            : worldbook
        )),
      };
    });

    await harness.send(applyPreparedMessage(prepared.previewId, `action_apply_final_primary_${change}_01`));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: {
        stage: 'apply-final-verification',
        field: 'primary-worldbooks',
        reason: change === 'content' ? 'readback-mismatch' : 'readback-unreadable',
      },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: `action_apply_final_primary_${change}_01`,
      error: expect.objectContaining({
        message: expect.stringContaining('primary-worldbooks'),
      }),
    }));
  });


  it.each(['managed content', 'managed ownership', 'added binding', 'missing binding'] as const)(
    'reports partial apply and preserves concurrent %s changes during final readback',
    async (change) => {
        const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId));
      const managedName = `DaoYuan Workshop · ${installationId}`;
      let concurrentState: typeof adapter.state | undefined;
      tamperBeforeFinalCapture(adapter, () => {
        if (change === 'managed content' || change === 'managed ownership') {
          adapter.state = {
            ...adapter.state,
            worldbooks: adapter.state.worldbooks.map((worldbook) => (
              worldbook.name === managedName ? {
                ...worldbook,
                entries: worldbook.entries.map((candidate) => (
                  candidate.name.startsWith('[MOD]') ? {
                    ...candidate,
                    ...(change === 'managed content'
                      ? { content: 'concurrent local edit' }
                      : { name: 'Unowned local entry' }),
                  } : candidate
                )),
              } : worldbook
            )),
          };
        } else {
          adapter.state = {
            ...adapter.state,
            bindings: {
              ...adapter.state.bindings,
              additional: change === 'added binding'
                ? [...adapter.state.bindings.additional, 'Concurrent Addon']
                : adapter.state.bindings.additional.filter((name) => name !== managedName),
            },
            worldbooks: change === 'added binding'
              ? [...adapter.state.worldbooks, { name: 'Concurrent Addon', entries: [] }]
              : adapter.state.worldbooks,
          };
        }
        concurrentState = structuredClone(adapter.state);
      });

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_final_drift_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: change.startsWith('managed') ? 'worldbook' : 'worldbook-bindings',
          reason: 'readback-mismatch',
        },
      });
      expect(adapter.state).toEqual(concurrentState);
      expect(reportedOperations()).toContain('prepared apply');
    },
  );


  describe('stalled apply writes', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each(['deadline', 'session close'] as const)(
      'does not submit a Worldbook edit when its native module loads after %s',
      async (stop) => {
        const timers = createVirtualTimers();
        const { adapter, harness, applyMessage } = await prepareApply(new FakeAdapter(), { timers: timers.port });
        const host = createOwnerHost({ nativeWorldbooks: true });
        const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => {
          if (stop === 'deadline') timers.advance(60_000);
          else harness.controller.invalidate();
          return host.loadWorldInfoModule();
        });
        adapter.replaceWorldbook = createSillyTavernWorkshopAdapter(bridge).replaceWorldbook;
        await harness.send(applyMessage('action_apply_load_worldbook'));

        expect(host.writesOf('editWorldbook')).toEqual([]);
        expect(harness.emitted.at(-1)).toMatchObject({
          type: 'failure',
          code: stop === 'deadline' ? 'partial-apply' : 'session-invalid',
          evidence: { persistence: { writes: [{
            target: 'managed-worldbook', outcome: stop === 'deadline' ? 'unknown' : 'not-submitted',
          }] } },
        });
      },
    );

    it.each(['before persistence', 'during confirmation'] as const)(
      'reports a timeout %s and fences late completion without continuing the plan',
      async (stage) => {
        const timers = createVirtualTimers();
        const { adapter, harness, applyMessage } = await prepareApply(new FakeAdapter(), { timers: timers.port });
        const write = adapter.replaceWorldbook.bind(adapter);
        const started = deferred();
        const pending = deferred();
        adapter.replaceWorldbook = (...args) => fromAsync(async () => {
          started.resolve();
          if (stage === 'before persistence') await pending.promise;
          await runPromise(write(...args));
          if (stage === 'during confirmation') await pending.promise;
        });
        const actionId = 'action_apply_stalled_0123456789';
        const applying = harness.send(applyMessage(actionId));
        await started.promise;
        let idleFinished = false;
        const idle = harness.controller.whenIdle().then(() => { idleFinished = true; });
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'apply-state', state: 'mutating' });
        const terminal = harness.nextEmitted();
        timers.advance(60_000);

        const failure = await terminal;
        expect(failure).toMatchObject({
          type: 'failure', actionId, code: 'partial-apply', partial: true,
          diagnostic: { stage: 'apply-write', field: 'worldbook', reason: 'host-operation-timeout' },
          evidence: {
            hostCheck: { status: 'recorded', checkpoint: 'write-timeout', elapsedMs: 60_000, deadlineMs: 60_000 },
            // Virtual timers run each timer at its due time: 60 000 ms shows the deadline did not fire earlier.
            persistence: { completion: 'unknown', writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 60_000 }] },
            verification: { status: 'not-reached' },
          },
        });
        expect(failureReports).toHaveLength(1);
        expect(failureReports).toContainEqual(expect.objectContaining({
          operation: 'prepared apply',
          actionId,
          traceId: actionId,
          reason: 'host-operation-timeout',
          // One stalled target groups as one issue whatever the elapsed time.
          fingerprint: ['tavern', 'prepared apply', 'host-operation-timeout', 'managed-worldbook'],
          error: expect.objectContaining({ timeoutMs: 60_000, writeTarget: 'managed-worldbook' }),
          evidence: expect.objectContaining({
            timeoutMs: 60_000, writeTarget: 'managed-worldbook', elapsedMs: 60_000,
          }),
          diagnostics: expect.objectContaining({ partial: true }),
        }));
        if (failure.type !== 'failure') throw new TypeError('Expected timed-out write');
        expect(failure.evidence?.hostRead).toBeUndefined();
        expect(idleFinished).toBe(false);
        expect(adapter.state.worldbooks.length).toBe(stage === 'before persistence' ? 0 : 1);
        const scans = adapter.scanCount;
        await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'action_busy_capture_0123456789' });
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'busy' });
        expect(adapter.scanCount).toBe(scans);
        await harness.send({ ...frameBase(), type: 'cancel', actionId: 'action_busy_cancel_0123456789' });
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'busy' });

        pending.resolve();
        await applying;
        await idle;
        expect(adapter.state.worldbooks).toHaveLength(1);
        expect(adapter.calls).not.toContain('rebind');
        expect(adapter.scanCount).toBe(scans);
        expect(harness.emitted.filter(event => event.actionId === actionId
          && (event.type === 'failure' || event.type === 'result'))).toEqual([failure]);
        expect(harness.runtimeRefreshes).toEqual([]);
        const recovered = await capture(harness);
        expect(recovered.worldbookEntries).toMatchObject([{ entry: { enabled: true } }]);
        await apply(harness, plan(recovered.snapshotId, { enabled: false }), 'action_apply_after_timeout');
        expect(adapter.state.worldbooks[0]!.entries.find(({ name }) => name.startsWith('[MOD]')))
          .toMatchObject({ enabled: false });
      },
    );

    it('retains the timeout outcome when the host later rejects after session invalidation', async () => {
      const timers = createVirtualTimers();
      const { adapter, harness, applyMessage } = await prepareApply(new FakeAdapter(), { timers: timers.port });
      const started = deferred();
      const pending = deferred();
      adapter.replaceWorldbook = () => fromAsync(() => {
        started.resolve();
        return pending.promise;
      });
      const actionId = 'action_apply_late_failure_0123456789';
      const applying = harness.send(applyMessage(actionId));
      await started.promise;
      const terminal = harness.nextEmitted();
      timers.advance(60_000);
      const failure = await terminal;
      expect(failure).toMatchObject({ type: 'failure', actionId, code: 'partial-apply' });
      harness.controller.invalidate();
      pending.reject(new Error('Late host failure'));
      await applying;
      expect(harness.emitted.filter(event => event.actionId === actionId
        && (event.type === 'failure' || event.type === 'result'))).toEqual([failure]);
      expect(harness.adapter.calls).not.toContain('rebind');
    });
  });

  describe('final capture recovery', () => {
    const managedWrites = [
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ];

    afterEach(() => { vi.restoreAllMocks(); });

    it('does not report an acknowledged Worldbook as durable when final reads fail', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      adapter.worldbookWritesSubmitted = true;
      failFinalCapture(adapter, finalCaptureTimeout());

      await harness.send(applyMessage('action_apply_submitted_unreadable_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'partial-apply', partial: true,
        evidence: {
          persistence: {
            completion: 'partial-unknown', confirmedWriteCount: 1,
            writes: [
              { target: 'managed-worldbook', outcome: 'unknown' },
              { target: 'character-binding', outcome: 'confirmed' },
            ],
          },
          verification: { status: 'unreadable' },
        },
      });
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('returns the result when one recovery readback verifies the target', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const actionId = 'action_apply_final_recovered_01';

      await harness.send(applyMessage(actionId));

      const outcome = harness.emitted.at(-1);
      expect(outcome).toMatchObject({ type: 'result', actionId, partial: false });
      if (outcome?.type !== 'result') throw new TypeError('Expected the recovered apply result');
      expect(decodeWorkshopTavernSnapshotBytes(outcome.snapshotBytes).installation)
        .toMatchObject({ installationId });
      // Preflight, the failed final capture and one recovery readback; no write repeats.
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toHaveLength(1);
      // The stall that needed recovery stays visible to Console and Sentry,
      // marked as recovered. It is a child of the apply: the same action and trace.
      expect(failureReports).toHaveLength(1);
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'final capture',
        error: expect.any(WorkshopTavernAdapterError),
        actionId,
        traceId: actionId,
        diagnostics: expect.objectContaining({
          diagnostic: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          persistence: expect.objectContaining({ completion: 'confirmed' }),
          recovery: 'readback-recovered',
        }),
      }));

      await harness.send(applyMessage(actionId));
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', snapshotId: outcome.snapshotId });
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toHaveLength(1);
    });

    it('reports drift found by the recovery readback and writes nothing to repair it', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const managedName = `DaoYuan Workshop · ${installationId}`;
      let driftedState: typeof adapter.state | undefined;
      failFinalCaptureOnce(adapter, finalCaptureTimeout(), () => {
        adapter.state = {
          ...adapter.state,
          worldbooks: adapter.state.worldbooks.map((worldbook) => (
            worldbook.name === managedName
              ? {
                  ...worldbook,
                  entries: worldbook.entries.map((candidate) => (
                    candidate.name.startsWith('[MOD]')
                      ? { ...candidate, content: 'concurrent local edit' }
                      : candidate
                  )),
                }
              : worldbook
          )),
        };
        driftedState = structuredClone(adapter.state);
      });

      await harness.send(applyMessage('action_apply_final_recovery_drift_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'worldbook',
          reason: 'readback-mismatch',
        },
        evidence: {
          persistence: { completion: 'confirmed', confirmedWriteCount: 2 },
          verification: { status: 'mismatch', slot: 'managed-worldbook' },
        },
      });
      expect(adapter.state).toEqual(driftedState);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('keeps the writes confirmed but unverified when the recovery readback fails too', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const readFailure = finalCaptureTimeout();
      const scansBefore = adapter.scanCount;
      failFinalCapture(adapter, readFailure);
      const actionId = 'action_apply_final_capture_failure_01';

      await harness.send(applyMessage(actionId));

      const failure = {
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'worldbook-entry',
          reason: 'host-operation-timeout',
        },
        evidence: {
          persistence: { completion: 'confirmed', confirmedWriteCount: 2 },
          verification: { status: 'unreadable', slot: null },
          readback: {
            status: 'recorded',
            firstRead: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          },
        },
      };
      expect(harness.emitted.at(-1)).toMatchObject(failure);
      // Preflight, the failed final capture and exactly one recovery readback.
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
      // One report, the apply's terminal: unreadable after the retry, with the
      // first read's bounded facts, so the record states the final outcome.
      expect(failureReports).toHaveLength(1);
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'prepared apply',
        error: expect.objectContaining({ cause: readFailure }),
        actionId,
        traceId: actionId,
        diagnostics: expect.objectContaining({
          diagnostic: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          partial: true,
          persistence: expect.objectContaining({ completion: 'confirmed' }),
          verification: { status: 'unreadable', slot: null },
          firstReadback: {
            diagnostic: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
            submission: 'unknown',
          },
        }),
      }));
      expect(failureReports[0]!.diagnostics).not.toHaveProperty('recovery');

      // The stored failure replays without another read or write.
      await harness.send(applyMessage(actionId));
      expect(harness.emitted.at(-1)).toMatchObject(failure);
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);

      // Reading again later, as the page asks, sees the committed installation.
      adapter.scanError = null;
      expect(await capture(harness)).toMatchObject({ installation: { installationId } });
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not start a recovery readback after the session closed', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      // The final capture fails as the session closes, and would keep failing.
      tamperBeforeFinalCapture(adapter, () => {
        harness.controller.invalidate();
        adapter.scanError = finalCaptureTimeout();
      });

      await harness.send(applyMessage('action_apply_final_closed_before_recovery_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-final-verification', reason: 'host-operation-timeout' },
      });
      expect(adapter.scanCount - scansBefore).toBe(2);
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not report success when the session closes during the recovery readback', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const recovery = holdRecoveryReadback(adapter);
      const actionId = 'action_apply_final_closed_during_recovery_01';

      const pendingApply = harness.send(applyMessage(actionId));
      await recovery.started;
      harness.controller.invalidate();
      recovery.release();
      await pendingApply;

      // The target may well have been saved, but this session can no longer say so.
      expect(harness.emitted.find((event) => event.type === 'result')).toBeUndefined();
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId,
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-final-verification', field: 'snapshot', reason: 'session-closed' },
        evidence: { verification: { status: 'session-invalidated' } },
      });
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('refuses cancellation while the recovery readback runs, then finishes the apply', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const recovery = holdRecoveryReadback(adapter);
      const actionId = 'action_apply_final_cancel_during_recovery_01';

      const pendingApply = harness.send(applyMessage(actionId));
      await recovery.started;
      await harness.send({ ...frameBase(), type: 'cancel', actionId: 'action_cancel_recovery_01' });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId: 'action_cancel_recovery_01',
        code: 'busy',
      });
      recovery.release();
      await pendingApply;

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', actionId, partial: false });
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not read back after a write whose completion is unknown', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      // The owner's durable confirmation timed out: the file may or may not hold the target.
      adapter.beforeWorldbookReplacement = () => {
        adapter.beforeWorldbookReplacement = null;
        throw new WorkshopTavernAdapterError({
          stage: 'apply-write',
          field: 'worldbook',
          reason: 'host-operation-timeout',
        });
      };

      await harness.send(applyMessage('action_apply_unknown_completion_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        evidence: {
          persistence: {
            completion: 'unknown',
            writes: [{ target: 'managed-worldbook', outcome: 'unknown' }],
          },
          verification: { status: 'not-reached' },
        },
      });
      // Only the preflight read ran: nothing was verified, recovered or rewritten.
      expect(adapter.scanCount - scansBefore).toBe(1);
      expect(adapter.calls).toEqual([managedWrites[0]]);
      expect(harness.runtimeRefreshes).toEqual([]);
    });
  });

  it.each(['session-closed', 'character-changed'] as const)('labels a %s invalidation during final verification without changing recovery', async (invalidation) => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    tamperBeforeFinalCapture(adapter, () => {
      if (invalidation === 'session-closed') {
        harness.controller.invalidate();
        return;
      }
      // The final scan still sees the pinned character; the host event lands during readback.
      adapter.getCurrentCharacterId = () => fromAsync(async () => 'switched-avatar.png');
      void harness.controller.handleCharacterChange((event) => harness.emitted.push(event));
    });
    const actionId = `action_apply_final_${invalidation}_01`;

    await harness.send(applyPreparedMessage(prepared.previewId, actionId));

    expect(harness.emitted.find((event) => event.type === 'failure' && event.actionId === actionId)).toMatchObject({
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-final-verification', field: 'snapshot', reason: invalidation },
    });
    const reported = expect.objectContaining({
      name: 'WorkshopTavernFinalSessionInvalidatedError',
      message: expect.stringContaining('session-invalidated'),
      invalidation,
    });
    expect(failureReports).toContainEqual(expect.objectContaining({ traceId: actionId, error: reported }));
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: reported,
      actionId,
      reason: invalidation,
      diagnostics: expect.objectContaining({ partial: true }),
    }));
  });

  describe('Worldbook writes an owner refuses before submission', () => {
    /** The terminal of a refused write: stale, nothing written, and the comparison that refused it. */
    const refusal = (reason: string, target: 'managed-worldbook' | 'primary-worldbook') => ({
      type: 'failure',
      code: 'stale',
      partial: false,
      diagnostic: { stage: 'apply-write', field: 'worldbook', reason },
      evidence: { persistence: { completion: 'not-submitted', writes: [{ target, outcome: 'conflict-not-applied' }] } },
    });

    it.each([
      {
        guard: 'a different local edit in the World Info cache',
        reason: 'conflict-cache-diverged',
        conflict: { origin: 'working-copy-diverged', checkpoint: 'worldbook-cache' },
        refuse: (host: OwnerHost, name: string) => {
          host.worldInfoCache.set(name, { entries: { 0: persistedWorldbookEntry({ uid: 0, comment: 'Local edit' }) } });
        },
      },
      {
        guard: 'an existing book whose name differs only by case',
        reason: 'conflict-target-exists',
        conflict: { origin: 'target-exists', checkpoint: 'worldbook-create' },
        refuse: (host: OwnerHost, name: string) => {
          host.server.worldNames = [name.toLowerCase()];
        },
      },
    ])('names $guard as $reason', async ({ reason, conflict, refuse }) => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const host = createOwnerHost({ nativeWorldbooks: true });
      const owner = createSillyTavernWorkshopAdapter(
        createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule),
      );
      adapter.replaceWorldbook = (...args: Parameters<WorkshopTavernAdapter['replaceWorldbook']>) => {
        refuse(host, args[0]);
        return owner.replaceWorldbook(...args);
      };
      await harness.send(applyMessage('action_apply_refused_worldbook'));

      const refused = harness.emitted.at(-1)!;
      // The public reason stays; the owner's guard and checkpoint travel as evidence.
      expect(refused).toMatchObject(refusal(reason, 'managed-worldbook'));
      expect(refused).toMatchObject({ evidence: { conflict: { status: 'recorded', ...conflict } } });
      expect(workshopTavernHostMessageCodec.encode(refused).schemaVersion).toBe(13);
      expect(host.writesOf('editWorldbook')).toEqual([]);
      // An expected refusal is no fault to report.
      expect(reportedOperations()).toEqual([]);
    });

    it('names a stored target that changed under a compatibility writer', async () => {
      const adapter = new FakeAdapter();
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: 'Local entry' }] }],
      };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, withPrimarySwitches(
        plan(snapshot.snapshotId, { installed: false }),
        [{ sourceId: snapshot.worldbookEntries[0]!.sourceId, enabled: false }],
      ), []);
      // Another tab switched the entry off after the capture.
      const host = createOwnerHost();
      host.server.worldbooks.set('User Primary', {
        entries: { 41: persistedWorldbookEntry({ uid: 41, comment: 'Local entry', disable: true }) },
      });
      // An adapter released before the apply writers rereads the target itself.
      const owner = createSillyTavernWorkshopAdapter({
        ...createWorkshopTavernOwnerBridge(host.window),
        applyWorldbookWrites: undefined,
      });
      adapter.setWorldbookEntriesEnabled = (...args) => owner.setWorldbookEntriesEnabled(...args);
      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_changed_switch'));

      expect(harness.emitted.at(-1)).toMatchObject({
        ...refusal('conflict-target-changed', 'primary-worldbook'),
        evidence: { conflict: { status: 'recorded', origin: 'persisted-target-changed', checkpoint: 'worldbook-persisted-read' } },
      });
      expect(host.writesOf('editWorldbook')).toEqual([]);
      expect(reportedOperations()).toEqual([]);
    });

    it('keeps a refusal from an owner released before refusals named their comparison', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      // The shipped owner's refusal: its code and owner, without a comparison.
      const shipped = Object.assign(new TypeError('Workshop Worldbook target changed'), {
        code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner',
      });
      const owner = createSillyTavernWorkshopAdapter({
        ...createWorkshopTavernOwnerBridge(createOwnerHost().window),
        applyWorldbookWrites: undefined,
        createOrReplaceWorldbook: () => { throw shipped; },
      });
      adapter.replaceWorldbook = owner.replaceWorldbook;
      await harness.send(applyMessage('action_apply_shipped_refusal'));

      expect(harness.emitted.at(-1)).toMatchObject(refusal('conflict-unclassified', 'managed-worldbook'));
      // Its guard is unknown, so none is claimed for it.
      expect(harness.emitted.at(-1)).not.toHaveProperty('evidence.conflict');
      expect(reportedOperations()).toEqual([]);
    });

    it.each([
      { source: 'malformed', raw: { status: 'recorded', differences: [] }, issueCount: expect.any(Number) },
      { source: 'already omitted', raw: { status: 'omitted', reason: 'schema-invalid', issueCount: 7 }, issueCount: 7 },
    ])('delivers the refusal with omitted evidence when owner details are $source', async ({ raw, issueCount }) => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const owner = createSillyTavernWorkshopAdapter({
        ...createWorkshopTavernOwnerBridge(createOwnerHost().window),
        applyWorldbookWrites: undefined,
        createOrReplaceWorldbook: () => {
          throw Object.assign(new TypeError(), {
            code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner',
            conflict: 'cache-diverged', cacheConflict: raw,
          });
        },
      });
      adapter.replaceWorldbook = owner.replaceWorldbook;
      await harness.send(applyMessage('action_apply_omitted_cache_evidence'));

      expect(harness.emitted.at(-1)).toMatchObject({
        ...refusal('conflict-cache-diverged', 'managed-worldbook'),
        evidence: {
          persistence: { completion: 'not-submitted' },
          cacheConflict: { status: 'omitted', reason: 'schema-invalid', issueCount },
        },
      });
    });

    /** Sets up an installed Regex + managed Worldbook ready for an update or switch-only apply. */
    async function setupManagedRegexInstallation() {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const initialSnapshot = await capture(harness);
      await apply(
        harness,
        managedRegexPlan(initialSnapshot.snapshotId, [0]),
        'action_apply_cache_guard_initial',
      );
      const managedName = adapter.state.worldbooks[0]!.name;
      const persistedBook = {
        entries: {
          0: persistedWorldbookEntry({ uid: 0, comment: 'Stored entry', content: 'persisted body' }),
        },
      };
      // Give the fake adapter a real SillyTavern raw book fingerprint so the
      // owner bridge compares against the same JSON structure it sees on Tavern.
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((book) => (
          book.name === managedName ? { ...book, rawFingerprint: JSON.stringify(persistedBook) } : book
        )),
      };
      const host = createOwnerHost({ nativeWorldbooks: true });
      host.server.worldbooks.set(managedName, structuredClone(persistedBook));
      const owner = createSillyTavernWorkshopAdapter(
        createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule),
      );
      adapter.checkWorldbookCache = (...args) => owner.checkWorldbookCache!(...args);
      const snapshot = await capture(harness);
      return { adapter, harness, host, owner, managedName, persistedBook, snapshot };
    }

    it('stops before writing character Regexes when the managed Worldbook cache already diverges', async () => {
      const { adapter, harness, host, owner, managedName, persistedBook, snapshot } = await setupManagedRegexInstallation();
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0], {
        version: '1.1.0',
        sha256: upgradedArtifactSha256,
        documentSha256: upgradedReleaseDocumentSha256,
      }));
      const callsBefore = adapter.calls.length;
      const regexesBefore = structuredClone(adapter.state.regexes);
      // The stale tab cache holds an extra entry UID.
      host.worldInfoCache.set(managedName, {
        entries: {
          ...structuredClone(persistedBook.entries),
          99: persistedWorldbookEntry({ uid: 99, content: 'stale extra secret body' }),
        },
      });
      adapter.replaceWorldbook = (...args) => owner.replaceWorldbook(...args);

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_preflight_cache_conflict'));

      const terminal = harness.emitted.at(-1);
      expect(terminal).toMatchObject({
        type: 'failure',
        code: 'stale',
        partial: false,
        diagnostic: { stage: 'apply-preflight', field: 'worldbook', reason: 'conflict-cache-diverged' },
        evidence: {
          persistence: {
            status: 'recorded',
            completion: 'not-submitted',
            confirmedWriteCount: 0,
            writes: [],
            omittedWriteCount: 0,
          },
          verification: { status: 'not-reached' },
          cacheConflict: {
            status: 'recorded',
            entryCounts: { cached: 2, expected: 1 },
            differences: [{ scope: 'entry', change: 'cached-only', uid: 99 }],
            truncated: false,
          },
        },
      });
      // Neither character Regexes nor the managed Worldbook were written.
      expect(adapter.state.regexes).toEqual(regexesBefore);
      expect(adapter.calls.slice(callsBefore)).toEqual([]);
      expect(host.writesOf('editWorldbook')).toEqual([]);
      expect(JSON.stringify(terminal)).not.toContain('stale extra secret body');
      expect(reportedOperations()).toEqual([]);
    });

    it('proceeds when the cache matches at preflight and still catches divergence introduced before Worldbook submission', async () => {
      const { adapter, harness, host, owner, managedName, persistedBook, snapshot } = await setupManagedRegexInstallation();
      const prepared = await prepare(harness, managedRegexPlan(snapshot.snapshotId, [0], {
        version: '1.1.0',
        sha256: upgradedArtifactSha256,
        documentSha256: upgradedReleaseDocumentSha256,
      }));
      // Matching cache at preflight passes; divergence is introduced after Regexes save.
      host.worldInfoCache.set(managedName, structuredClone(persistedBook));
      adapter.replaceWorldbook = (...args) => {
        host.worldInfoCache.set(managedName, {
          entries: {
            0: persistedWorldbookEntry({ uid: 0, comment: 'Stored entry', content: 'edited mid-apply secret' }),
          },
        });
        return owner.replaceWorldbook(...args);
      };

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_mid_apply_cache_conflict'));

      const terminal = harness.emitted.at(-1);
      expect(terminal).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-write', field: 'worldbook', reason: 'conflict-cache-diverged' },
        evidence: {
          persistence: {
            status: 'recorded',
            completion: 'partial-confirmed',
            confirmedWriteCount: 1,
            writes: [
              { target: 'character-regexes', outcome: 'confirmed' },
              { target: 'managed-worldbook', outcome: 'conflict-not-applied' },
            ],
            omittedWriteCount: 0,
          },
          verification: { status: 'not-reached' },
          cacheConflict: {
            status: 'recorded',
            entryCounts: { cached: 1, expected: 1 },
            differences: [{ scope: 'entry', change: 'changed', uid: 0, field: 'content' }],
            truncated: false,
          },
        },
      });
      expect(host.writesOf('editWorldbook')).toEqual([]);
      expect(JSON.stringify(terminal)).not.toContain('edited mid-apply secret');
    });

    it('leaves an update that does not write the managed Worldbook unaffected by its cache', async () => {
      const { adapter, harness, host, managedName } = await setupManagedRegexInstallation();
      adapter.state = {
        ...adapter.state,
        bindings: { ...adapter.state.bindings, primary: 'User Primary' },
        worldbooks: [
          ...adapter.state.worldbooks,
          { name: 'User Primary', entries: [{ ...entry(), uid: 41, name: 'Primary entry', enabled: true }] },
        ],
      };
      const snapshot = await capture(harness);
      const primaryEntry = snapshot.worldbookEntries.find((candidate) => candidate.source === 'primary')!;
      // Switch-only apply toggles a primary Worldbook entry while keeping the installed package untouched.
      const prepared = await prepare(
        harness,
        withPrimarySwitches(
          managedRegexPlan(snapshot.snapshotId, [0], { bodyMode: 'preserve-current', enabled: true }),
          [{ sourceId: primaryEntry.sourceId, enabled: false }],
        ),
        [],
      );
      const callsBefore = adapter.calls.length;
      host.worldInfoCache.set(managedName, {
        entries: { 99: persistedWorldbookEntry({ uid: 99, content: 'unrelated cache divergence' }) },
      });

      await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_switch_only_ignores_cache'));

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', partial: false });
      expect(adapter.calls.slice(callsBefore)).toEqual(['worldbook-switch:User Primary']);
      expect(adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries[0]?.enabled).toBe(false);
    });
  });

  it('sends a known partial change when the failed write was proved not applied', async () => {
    const adapter = new FakeAdapter();
    const initial = createHarness(adapter);
    const initialSnapshot = await capture(initial);
    await apply(
      initial,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_partial_confirmed_initial_01',
    );
    const upgradeSnapshot = await capture(initial);
    const prepared = await prepare(initial, managedRegexPlan(upgradeSnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    }));
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      throw new WorkshopTavernMutationConflictError();
    };

    await initial.send(applyPreparedMessage(prepared.previewId, 'action_apply_partial_confirmed_01'));

    expect(initial.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      evidence: {
        persistence: {
          completion: 'partial-confirmed',
          writes: [
            { target: 'character-regexes', outcome: 'confirmed' },
            { target: 'managed-worldbook', outcome: 'conflict-not-applied' },
          ],
        },
      },
    });
    // The Tavern runtime's own event states the same completion.
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.any(Error),
      actionId: 'action_apply_partial_confirmed_01',
      diagnostics: expect.objectContaining({ persistence: expect.objectContaining({ completion: 'partial-confirmed' }) }),
    }));
  });

  it.each([false, true])('refuses a managed Worldbook edited in place after the preflight (preflight-aware writer: %s)', async (preflightAware) => {
    const adapter = new FakeAdapter();
    adapter.preflightAwareWorldbookWrites = preflightAware;
    const initial = createHarness(adapter);
    const initialSnapshot = await capture(initial);
    await apply(initial, managedRegexPlan(initialSnapshot.snapshotId, [0]), 'action_apply_in_place_edit_initial_01');
    const upgradeSnapshot = await capture(initial);
    const prepared = await prepare(initial, managedRegexPlan(upgradeSnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    }));
    const managed = adapter.state.worldbooks[0]!;
    const edited = managed.entries.at(-1) as { content: string };
    const worldbookReads = vi.spyOn(adapter, 'readWorldbook');
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      worldbookReads.mockClear();
      // The same stored array and entry objects, so only their content differs.
      edited.content = `${edited.content} edited`;
    };

    await initial.send(applyPreparedMessage(prepared.previewId, 'action_apply_in_place_edit_01'));

    expect(initial.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      evidence: { persistence: { writes: expect.arrayContaining([
        expect.objectContaining({ target: 'managed-worldbook', outcome: 'conflict-not-applied' }),
      ]) } },
    });
    expect(adapter.state.worldbooks[0]).toBe(managed);
    expect(edited.content).toMatch(/ edited$/u);
    // Only the default fixture's replacement reads the book again to compare it.
    expect(worldbookReads.mock.calls.some(([, options]) => options === undefined)).toBe(!preflightAware);
  });

  it('reports where final readback departs from the target without compared content', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === managedName ? {
            ...worldbook,
            entries: worldbook.entries.map((candidate) => (
              candidate.name.startsWith('[MOD]')
                ? { ...candidate, content: 'private concurrent edit' }
                : candidate
            )),
          } : worldbook
        )),
      };
    });
    const actionId = 'action_apply_final_difference_01';

    await harness.send(applyPreparedMessage(prepared.previewId, actionId));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
      evidence: {
        persistence: { status: 'recorded', completion: 'confirmed' },
        verification: { status: 'mismatch', slot: 'managed-worldbook' },
        changes: { kind: 'apply', added: 1, removed: 0, updated: 0 },
        readback: {
          status: 'recorded',
          firstDifference: {
            path: '$.entries[0].content', firstDifferenceIndex: 0,
            observedUid: expect.any(Number), targetUid: expect.any(Number),
          },
        },
      },
    });
    expect(failureReports).toHaveLength(1);
    const { operation, error: reported, actionId: reportedActionId, diagnostics } = failureReports[0]!;
    expect(operation).toBe('prepared apply');
    expect(reportedActionId).toBe(actionId);
    expect(diagnostics).toMatchObject({
      partial: true,
      persistence: { completion: 'confirmed' },
      verification: { status: 'mismatch', slot: 'managed-worldbook' },
    });
    expect(reported).toMatchObject({
      name: 'WorkshopTavernApplyReadbackMismatchError',
      slot: 'managed-worldbook',
      message: expect.stringContaining('first difference at $.entries[0].content'),
      differences: [{
        path: '$.entries[0].content',
        observed: 'string',
        target: 'string',
        observedLength: 'private concurrent edit'.length,
        targetLength: 'managed content'.length,
        firstDifferenceIndex: 0,
      }],
      differencesTruncated: false,
    });
    const uploaded = JSON.stringify({ ...(reported as object), message: (reported as Error).message });
    expect(uploaded).not.toContain('private concurrent edit');
    expect(uploaded).not.toContain('managed content');
    expect(failureReports).toContainEqual(expect.objectContaining({ traceId: actionId, error: reported }));
  });

  it('masks host-persisted metadata keys and bounds the reported differences', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const planted = Object.fromEntries(Array.from({ length: 9 }, (_, index) => (
      [`AliceSecretLore${index}`, `planted secret ${index}`]
    )));
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === managedName ? {
            ...worldbook,
            entries: worldbook.entries.map((candidate) => {
              if (!candidate.name.startsWith('[MOD]')) return candidate;
              const identity = candidate.extra?.daoyuanWorkshopEntry as Readonly<{ data: object }>;
              return {
                ...candidate,
                extra: { ...candidate.extra, daoyuanWorkshopEntry: { ...identity, data: { ...identity.data, ...planted } } },
              };
            }),
          } : worldbook
        )),
      };
    });

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_final_masked_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
    });
    const reported = failureReports[0]?.error;
    const masked = { path: '$.entries[0].extra.daoyuanWorkshopEntry[?][?]', observed: 'string', target: 'missing' };
    expect(harness.emitted.at(-1)).toMatchObject({ evidence: { readback: { firstDifference: masked } } });
    expect(JSON.stringify(harness.emitted.at(-1))).not.toContain('AliceSecretLore');
    expect(reported).toMatchObject({
      slot: 'managed-worldbook',
      differences: Array.from({ length: 8 }, () => masked),
      differencesTruncated: true,
    });
    const uploaded = JSON.stringify({ ...(reported as object), message: (reported as Error).message });
    expect(uploaded).not.toContain('AliceSecretLore');
    expect(uploaded).not.toContain('planted secret');
  });

  it('keeps an uncomparable final readback as the cause instead of a bare mismatch', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        bindings: { ...adapter.state.bindings, additional: [...adapter.state.bindings.additional, '\uD800'] },
      };
    });

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_final_uncomparable_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook-bindings', reason: 'readback-uncomparable' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.objectContaining({
        name: 'WorkshopTavernApplyReadbackMismatchError',
        slot: 'bindings',
        message: expect.stringContaining('could not compare slot bindings'),
        cause: expect.objectContaining({ message: expect.stringContaining('unpaired Unicode surrogate') }),
        differences: [{ path: '$.additional', observed: 'array', target: 'array', observedLength: 2, targetLength: 1 }],
      }),
      actionId: 'action_apply_final_uncomparable_01',
      diagnostics: expect.objectContaining({ partial: true }),
    }));
  });



  it.each(['id', 'scriptName'] as const)(
    'checks built-in Regex uniqueness by UUID when %s is duplicated',
    async (duplicateField) => {
        const adapter = new FakeAdapter();
      const target = builtinRegex(0, 'ordinary-target');
      const other = builtinRegex(1, 'other');
      const duplicate = {
        ...other,
        [duplicateField]: target[duplicateField],
      };
      adapter.state = { ...adapter.state, regexes: [target, duplicate] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = withCardRegexes(
        plan(snapshot.snapshotId, { installed: false }),
        [ordinaryRegexChange(snapshot, target, false)],
      );

      if (duplicateField === 'id') {
        await expect(prepare(harness, selectedPlan, [])).rejects.toThrow('Expected prepared');
        expect(adapter.calls).toEqual([]);
      } else {
        await apply(harness, selectedPlan, 'apply-same-name-distinct-id', []);
        expect(adapter.state.regexes.find(({ id }) => id === target.id)?.enabled).toBe(false);
        expect(adapter.state.regexes.find(({ id }) => id === duplicate.id)).toEqual(duplicate);
      }
      if (duplicateField === 'id') {
        expect(reportedOperations()).toContain('apply preparation');
      } else expect(failureReports).toEqual([]);
    },
  );

  it('applies two same-name built-in Regex changes by their distinct UUIDs', async () => {
    const adapter = new FakeAdapter();
    const first = builtinRegex(0, 'first');
    const second = { ...builtinRegex(1, 'second'), scriptName: first.scriptName };
    adapter.state = { ...adapter.state, regexes: [first, second] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selected = withCardRegexes(plan(snapshot.snapshotId, { installed: false }), [
      ordinaryRegexChange(snapshot, first, false), ordinaryRegexChange(snapshot, second, false),
    ]);
    await apply(harness, selected, 'apply-two-same-name-regexes', []);
    expect(adapter.state.regexes).toEqual([
      { ...first, enabled: false }, { ...second, enabled: false },
    ]);
  });

  it('preserves unrelated Regex drift when no character Regex write is needed', async () => {
    const harness = createHarness();
    const unrelated = { ...builtinRegex(9, 'local'), id: uncontrolledRegexId };
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: [unrelated],
    };
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: [{ ...unrelated, findRegex: '/changed-locally/gu' }],
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_000002'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'result',
    });
    expect(harness.adapter.calls).not.toEqual([]);
    expect(harness.adapter.state.regexes).toEqual([{
      ...unrelated,
      findRegex: '/changed-locally/gu',
    }]);
  });

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'reports rejected %s verification before any Tavern write',
    async (stage) => {
        const harness = createHarness();
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      const registrySnapshot = registrySnapshotTransfer();
      registrySnapshot.descriptorBytes[0] = 255;
      const artifacts = [artifactTransfer(selectedPlan)];
      artifacts[0].artifactBytes[0] = 255;
      harness.verify.mockImplementationOnce(async (input) => {
        expect(input).toMatchObject({ registrySnapshot, artifacts });
        throw new WorkshopDymodVerificationError('digest-mismatch', { stage });
      });
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_bad_material_01',
        plan: selectedPlan,
        registrySnapshot,
        artifacts,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
        diagnostic: { stage: 'artifact-verification', field: stage },
      });
      expect(harness.adapter.calls).toEqual([]);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'reports crypto failure at %s with the current host protocol before writes',
    async (stage) => {
        const harness = createHarness();
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      harness.verify.mockRejectedValueOnce(new WorkshopDymodCryptoError(
        stage,
        new CryptoOperationError(
          'CRYPTO_ALGORITHM_UNSUPPORTED', 'Ed25519', 'import-key',
          { cause: new DOMException('private browser detail', 'NotSupportedError') },
        ),
      ));

      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_crypto_01',
        plan: selectedPlan,
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [artifactTransfer(selectedPlan)],
      });

      const failure = harness.emitted.at(-1);
      expect(failure).toMatchObject({
        type: 'failure',
        code: 'host-incompatible',
        partial: false,
        diagnostic: { stage: 'artifact-verification', field: stage },
      });
      expect(workshopTavernHostMessageDataSchemaV8.safeParse(failure).success).toBe(true);
      expect(JSON.stringify(failure)).not.toContain('private browser detail');
      expect(harness.adapter.calls).toEqual([]);
      expect(harness.emitted.some((message) => message.type === 'prepared')).toBe(false);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );


  it.each([
    ['clock rollback', 99],
    ['expiry', 200],
  ] as const)(
    'rechecks Registry authority %s before the first Tavern write',
    async (boundary, applyNow) => {
      let now = 150;
      const harness = createHarness(new FakeAdapter(), { now: () => now });
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      const verification = verifiedTransportFor(
        selectedPlan,
        [artifactTransfer(selectedPlan)],
      );
      harness.verify.mockResolvedValueOnce({
        ...verification,
        registry: {
          ...verification.registry,
          validFromEpochMilliseconds: 100,
          expiresAtEpochMilliseconds: 200,
        },
      });
      const prepared = await prepare(harness, selectedPlan);
      now = applyNow;

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: `action_apply_registry_${boundary.replace(' ', '_')}_01`,
        previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
        diagnostic: {
          stage: 'artifact-verification',
          field: 'registry-snapshot',
        },
      });
      expect(harness.adapter.calls).toEqual([]);
    },
  );

  it('stops after a failed first-install binding and reports partial state', async () => {
    const adapter = new FakeAdapter();
    adapter.failRebind = true;
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_000003'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(adapter.calls).toEqual([
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ]);
    expect(adapter.state.bindings.additional).toEqual([]);
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('keeps the exhausted settings receipt deadline in the host report when the page requires a positive budget', async () => {
    const { adapter, harness, applyMessage } = await prepareApply();
    const rebind = adapter.rebindCurrentCharacter.bind(adapter);
    adapter.rebindCurrentCharacter = (...args) => fromAsync(async () => {
      await runPromise(rebind(...args));
      // The binding readback used the whole budget before the native save receipt arrived.
      throw new WorkshopTavernAdapterError(
        { stage: 'apply-write', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
        { cause: Object.assign(new Error(), { hostOperation: 'waitForSettingsReceipt', timeoutMs: 0, elapsedMs: 1 }) },
      );
    });

    await harness.send(applyMessage('action_binding_receipt_timeout'));

    expect(failureReports.at(-1)?.diagnostics).toMatchObject({
      hostRead: { status: 'timed-out', operation: 'waitForSettingsReceipt', deadlineMs: 0, elapsedMs: 1 },
      outcome: 'unknown',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'partial-apply',
      evidence: {
        hostRead: { status: 'omitted', reason: 'schema-invalid' },
        persistence: { completion: 'partial-unknown' },
      },
    });
  });

  it('keeps the actual write stage when a later operation was not submitted', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    adapter.rebindCurrentCharacter = () => fromAsync(async () => {
      throw new WorkshopTavernAdapterError(
        { stage: 'apply-preflight', field: 'worldbook-bindings' },
        { cause: new Error('binding read failed') },
        'not-submitted',
      );
    });
    await harness.send(applyPreparedMessage(prepared.previewId, 'action_later_not_submitted_01'));
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'partial-apply', partial: true,
      diagnostic: { stage: 'apply-write', field: 'worldbook-bindings' },
    });
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(adapter.state.bindings.additional).toEqual([]);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('does not replace a same-name local Worldbook created at the owner boundary', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const localEntry = {
      ...entry(),
      uid: 901,
      name: 'Concurrent local Worldbook',
      content: 'must remain local',
    };
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      adapter.state = {
        ...adapter.state,
        worldbooks: [...adapter.state.worldbooks, {
          name: managedName,
          entries: [localEntry],
        }],
      };
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_worldbook_owner_collision_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.state.worldbooks).toEqual([{
      name: managedName,
      entries: [localEntry],
    }]);
    expect(adapter.state.bindings.additional).toEqual([]);
    // The next capture says which book holds the name and that nothing in it proves an installation.
    expect((await capture(harness)).diagnostics).toContainEqual({
      code: 'ownership-ambiguous',
      ownership: {
        candidates: [expect.objectContaining({ worldbookName: managedName, reasons: ['binding-count', 'ledger-count'] })],
        omittedCandidateCount: 0,
      },
    });
  });

  it('preserves a concurrent binding change and reports the partial install', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    adapter.beforeRebind = () => {
      adapter.beforeRebind = null;
      adapter.state = {
        ...adapter.state,
        bindings: {
          primary: 'Concurrent Primary',
          additional: ['Concurrent Addon'],
        },
      };
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_binding_owner_conflict_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(adapter.state.bindings).toEqual({
      primary: 'Concurrent Primary',
      additional: ['Concurrent Addon'],
    });
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('recovers a unique orphan install only after its source-target plan is confirmed', async () => {
    const adapter = new FakeAdapter();
    adapter.failRebind = true;
    const first = createHarness(adapter);
    const firstSnapshot = await capture(first);
    const prepared = await prepare(first, plan(firstSnapshot.snapshotId));
    await first.send(applyPreparedMessage(prepared.previewId, 'action_apply_restart_01'));
    adapter.failRebind = false;
    adapter.calls.length = 0;

    const restarted = createHarness(adapter);
    const restartedSnapshot = await capture(restarted);
    expect(restartedSnapshot.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'orphan-binding-marker' }),
      { code: 'installation-recovery-required' },
    ]));
    expect(restartedSnapshot.installation).toMatchObject({
      installationId,
      revision: 1,
      packages: [{ packageId }],
    });
    expect(adapter.calls).toEqual([]);

    await apply(
      restarted,
      plan(restartedSnapshot.snapshotId),
      'action_apply_restart_recovery_01',
    );

    expect(adapter.state.bindings.additional).toEqual([
      `DaoYuan Workshop · ${installationId}`,
    ]);
    expect(managedLedger(adapter)).toMatchObject({
      installationId,
      revision: 2,
      packages: [{ packageId }],
    });
    expect(reportedOperations()).toContain('prepared apply');
  });

  // #1295: Regexes on the page that the saved card lacks stop the apply until the user saves or reloads.
  it('refuses unsaved character Regexes before any write without reporting, and applies once saved', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initial = await capture(harness);
    const prepared = await prepare(harness, managedRegexPlan(initial.snapshotId, [0]));
    const captureRegexes = adapter.captureCharacterRegexes.bind(adapter);
    adapter.captureCharacterRegexes = () => fromAsync(async () => {
      throw new WorkshopTavernAdapterError(
        { stage: 'content-projection', field: 'character-regex', reason: 'character-regexes-unsynchronized' },
        { cause: new Error('fixture unsaved Regex') },
      );
    });

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_unsaved_regex_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'write-failed', partial: false,
      diagnostic: { stage: 'apply-preflight', reason: 'character-regexes-unsynchronized' },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toEqual([]);

    adapter.captureCharacterRegexes = captureRegexes;
    const saved = await capture(harness);
    await apply(harness, managedRegexPlan(saved.snapshotId, [0]), 'action_unsaved_regex_02');
    expect(adapter.calls).toContain('regex');
  });

  // #1287: the binding refused after the Regex and Worldbook writes of a first install.
  it.each(['persisted binding edit', 'card switch'] as const)(
    'recovers a first install whose binding a %s refused after earlier writes',
    async (change) => {
      const adapter = new FakeAdapter();
      adapter.worldbookWritesSubmitted = true;
      const first = createHarness(adapter);
      const initial = await capture(first);
      const prepared = await prepare(first, managedRegexPlan(initial.snapshotId, [0]));
      const concurrent = { primary: null, additional: ['Concurrent Addon'] };
      const otherCard = { ...adapter.state, characterId: 'other-avatar.png', regexes: [], bindings: concurrent };
      let ownCard: typeof adapter.state | undefined;
      adapter.beforeRebind = () => {
        adapter.beforeRebind = null;
        if (change === 'card switch') {
          ownCard = adapter.state;
          adapter.state = structuredClone(otherCard);
        } else adapter.state = { ...adapter.state, bindings: concurrent };
      };

      await first.send(applyPreparedMessage(prepared.previewId, 'action_binding_refused_01'));

      expect(first.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'partial-apply', partial: true,
        diagnostic: { stage: 'apply-write', field: 'worldbook-bindings' },
        evidence: { persistence: { completion: 'partial-unknown', confirmedWriteCount: 1, writes: [
          { target: 'character-regexes', outcome: 'confirmed' },
          { target: 'managed-worldbook', outcome: 'unknown' },
          { target: 'character-binding', outcome: 'conflict-not-applied' },
        ] } },
      });
      expect(adapter.calls).toEqual(['regex', `worldbook:DaoYuan Workshop · ${installationId}`]);
      if (change === 'card switch') {
        // Nothing reached the other card; the session ends with the switch.
        expect(adapter.state).toEqual(otherCard);
        adapter.state = ownCard!;
      }
      expect(adapter.state.bindings).toEqual(change === 'card switch' ? { primary: null, additional: [] } : concurrent);
      adapter.calls.length = 0;

      const harness = change === 'card switch' ? createHarness(adapter) : first;
      const reread = await capture(harness);
      expect(reread.diagnostics).toEqual(expect.arrayContaining([{ code: 'installation-recovery-required' }]));
      expect(reread.installation).toMatchObject({ installationId, revision: 1, packages: [{ packageId }] });
      expect(reread.regexes.map(({ managed }) => managed?.entryId)).toEqual([managedRegexEntryIds[0]]);

      await apply(
        harness,
        managedRegexPlan(reread.snapshotId, [0], { bodyMode: 'preserve-current' }),
        'action_binding_recovered_01',
        [],
      );

      // The confirmed Regex is not written again; the binding keeps the concurrent link.
      expect(adapter.calls).toEqual([`worldbook:DaoYuan Workshop · ${installationId}`, 'rebind']);
      expect(adapter.state.bindings.additional).toEqual([
        ...(change === 'card switch' ? [] : concurrent.additional),
        `DaoYuan Workshop · ${installationId}`,
      ]);
      expect(adapter.state.regexes).toHaveLength(1);
      expect(managedLedger(adapter)).toMatchObject({ installationId, revision: 2 });
    },
  );

  // #1402: Regexes and the link were confirmed, then the final read found no single owner.
  it.each([
    ['the linked book does not show its controls yet', []],
    ['another book claims the card', ['multiple-candidates', 'multiple-candidates']],
  ] as const)('writes nothing more when %s after the binding, and recovers on the next read', async (_cause, reasons) => {
    const { adapter, harness, applyMessage } = await prepareApply();
    adapter.worldbookWritesSubmitted = true;
    const managedName = `DaoYuan Workshop · ${installationId}`;
    let installed: typeof adapter.state | undefined;
    tamperBeforeFinalCapture(adapter, () => {
      installed = adapter.state;
      const book = adapter.state.worldbooks.find(({ name }) => name === managedName)!;
      adapter.state = { ...adapter.state, worldbooks: reasons.length === 0
        ? [{ ...book, entries: [] }]
        : [book, { ...book, name: 'Copied Workshop book' }],
      bindings: reasons.length === 0 ? adapter.state.bindings
        : { ...adapter.state.bindings, additional: [managedName, 'Copied Workshop book'] } };
    });

    await harness.send(applyMessage('action_apply_ambiguous_01'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'snapshot-blocked', reason: 'readback-mismatch' },
      evidence: {
        persistence: { completion: 'partial-unknown', writes: [
          { target: 'managed-worldbook', outcome: 'unknown' },
          { target: 'character-binding', outcome: 'confirmed' },
        ] },
        verification: { status: 'mismatch', slot: 'blocked' },
      },
    });
    expect(adapter.calls).toEqual([`worldbook:${managedName}`, 'rebind']);

    if (reasons.length > 0) {
      // Both books stay as they are, and the capture names them, until the user removes one.
      const ambiguous = await capture(harness);
      expect(ambiguous.installation).toBeNull();
      expect(ambiguous.diagnostics.flatMap(({ ownership }) => ownership?.candidates.flatMap((item) => item.reasons) ?? []))
        .toEqual(reasons);
      await expect(prepare(harness, plan(ambiguous.snapshotId))).rejects.toThrow('Expected prepared');
    }
    adapter.state = installed!;
    const reread = await capture(harness);
    expect(reread.installation).toMatchObject({ installationId, revision: 1 });
    expect(reread.diagnostics).not.toContainEqual(expect.objectContaining({ code: 'ownership-ambiguous' }));
    // The same plan is already installed, so applying it again writes nothing.
    await apply(harness, plan(reread.snapshotId), 'action_apply_ambiguous_02');
    expect(adapter.calls).toEqual([`worldbook:${managedName}`, 'rebind']);
  });

  it('releases a cancelled apply for the next capture while the World Info module is still loading', async () => {
    const { adapter, harness, applyMessage } = await prepareApply();
    const host = createOwnerHost();
    const started = deferred();
    const loading = deferred<never>();
    const owner = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window, undefined, () => {
      started.resolve();
      return loading.promise;
    }));
    adapter.checkWorldbookCache = owner.checkWorldbookCache;
    const actionId = 'action_apply_cancel_cache_preflight';
    const pending = harness.send(applyMessage(actionId));
    await started.promise;

    await harness.send({ ...frameBase(), type: 'cancel', actionId: 'action_cancel_cache_preflight' });
    const captureId = 'action_capture_after_cancel';
    await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: captureId });
    await pending;
    expect(harness.emitted.find((event) => event.type === 'failure' && event.actionId === actionId))
      .toMatchObject({ code: 'cancelled', partial: false });
    expect(harness.emitted.find((event) => event.actionId === captureId)).toMatchObject({ type: 'snapshot' });

    loading.reject(new Error('Late World Info module failure'));
    await harness.send(applyMessage(actionId));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', actionId, code: 'cancelled' });
    expect(adapter.calls).toEqual([]);
  });

  it('does not restore a preparation that was cancelled while verification was pending', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const verificationStarted = deferred<void>();
    const verification = deferred<WorkshopDymodVerifiedTransport>();
    harness.verify.mockImplementationOnce(() => {
      verificationStarted.resolve();
      return verification.promise;
    });
    const pendingPrepare = harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_slow_cancel_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    await verificationStarted.promise;

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_slow_prepare_01',
    });
    verification.resolve(verifiedTransportFor(
      selectedPlan,
      [artifactTransfer(selectedPlan)],
    ));
    await pendingPrepare;

    expect(harness.emitted).toContainEqual(expect.objectContaining({
      type: 'failure',
      actionId: 'action_prepare_slow_cancel_01',
      code: 'cancelled',
      partial: false,
    }));
    expect(harness.emitted).not.toContainEqual(expect.objectContaining({
      type: 'prepared',
      actionId: 'action_prepare_slow_cancel_01',
    }));
    await harness.send(applyPreparedMessage('preview_cancelled_prepare_01', 'action_apply_cancelled_prepare_01'));
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

  it('rejects apply admission immediately while an older action is still queued', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);
    const verificationStarted = deferred<void>();
    const verification = deferred<WorkshopDymodVerifiedTransport>();
    harness.verify.mockImplementationOnce(() => {
      verificationStarted.resolve();
      return verification.promise;
    });
    const pendingPrepare = harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_blocks_apply_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    await verificationStarted.promise;

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_blocked_admission_01'));
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_apply_blocked_admission_01',
      code: 'busy',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_blocking_prepare_01',
    });
    verification.resolve(verifiedTransportFor(
      selectedPlan,
      [artifactTransfer(selectedPlan)],
    ));
    await pendingPrepare;
  });

  it('admits one writer and never treats an in-flight write as cancelled', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);
    const writeStarted = deferred<void>();
    const releaseWrite = deferred<void>();
    const replaceWorldbook = adapter.replaceWorldbook.bind(adapter);
    adapter.replaceWorldbook = (...args) => fromAsync(async () => {
      writeStarted.resolve();
      await releaseWrite.promise;
      await runPromise(replaceWorldbook(...args));
    });
    const pendingApply = harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_single_writer_01'));
    await writeStarted.promise;

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_single_writer_02'));
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_apply_single_writer_02',
      code: 'busy',
      partial: false,
    });
    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_inflight_write_01',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_cancel_inflight_write_01',
      code: 'busy',
      partial: false,
    });
    // Installation maintenance shares the one writer.
    for (const message of [
      { type: 'inspect-installations', actionId: 'action_inspect_inflight_01' },
      {
        type: 'apply-maintenance',
        actionId: 'action_maintain_inflight_01',
        previewId: 'preview_maintain_0001',
        planHash: 'f'.repeat(64),
      },
    ] as const) {
      await harness.send({ ...frameBase(), ...message });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId: message.actionId,
        code: 'busy',
        partial: false,
      });
    }

    releaseWrite.resolve();
    await pendingApply;
    expect(harness.emitted).toContainEqual(expect.objectContaining({
      type: 'result',
      actionId: 'action_apply_single_writer_01',
      partial: false,
    }));
    expect(adapter.calls.filter((call) => call.startsWith('worldbook:')))
      .toHaveLength(1);
  });

  it('returns the matching terminal before invalidating a role-switched session', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    const prepared = await prepare(harness, selectedPlan);
    const finalCaptureStarted = deferred<void>();
    const releaseFinalCapture = deferred<void>();
    const scanOwnership = adapter.scanOwnership.bind(adapter);
    let scanCount = 0;
    adapter.scanOwnership = () => fromAsync(async () => {
      scanCount += 1;
      if (scanCount === 2) {
        finalCaptureStarted.resolve();
        await releaseFinalCapture.promise;
      }
      return runPromise(scanOwnership());
    });
    const actionId = 'action_apply_role_switch_final_capture_01';
    const pendingApply = harness.send(applyPreparedMessage(prepared.previewId, actionId));
    await finalCaptureStarted.promise;
    adapter.state = {
      ...adapter.state,
      characterId: 'other-character.png',
    };

    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );
    expect(harness.emitted.some(({ type }) => type === 'session-invalidated'))
      .toBe(false);
    releaseFinalCapture.resolve();
    await pendingApply;

    const failureIndex = harness.emitted.findIndex((event) => (
      event.type === 'failure' && event.actionId === actionId
    ));
    const invalidationIndex = harness.emitted.findIndex(
      ({ type }) => type === 'session-invalidated',
    );
    expect(harness.emitted[failureIndex]).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(invalidationIndex).toBeGreaterThan(failureIndex);
  });

  it('ends a prepared apply without a report when its session closes before any write', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    // The session closes while the apply's preflight read is running.
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      harness.controller.invalidate();
    };
    const actionId = 'action_apply_closed_before_write_01';

    await harness.send(applyPreparedMessage(prepared.previewId, actionId));

    expect(harness.emitted.find((event) => event.type === 'failure' && event.actionId === actionId))
      .toMatchObject({ code: 'session-invalid', partial: false });
    expect(adapter.calls).toEqual([]);
    // An apply that wrote nothing and ended with its session is not a host failure.
    expect(failureReports).toEqual([]);
  });

  it('cancels a prepared plan before the first Tavern mutation', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_000001',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'cancelled',
      partial: false,
    });
    await harness.send(applyPreparedMessage(prepared.previewId, 'action_apply_cancel_01'));
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

});
