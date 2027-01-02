import { bundleBindingsUnchanged } from './bundle-bindings';
import {
  WORKSHOP_TAVERN_READBACK_DEPTH,
  WORKSHOP_TAVERN_DIAGNOSTIC_FIELD_NAME,
  workshopWorldbookTitle,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernApplyReadbackSlot,
  type WorkshopTavernReadbackDifference as ApplyReadbackDifference,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import {
  omitTavernHelperScriptRuntimeStateV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals, type CanonicalJsonStringLengths } from '@daoyuan/schema/canonical-json';
import type { WorkshopDymodVerifiedRegistryAuthority } from '@daoyuan/rules/transport/verifier';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernWorldbookEnabledChange,
} from '../adapters';
import { workshopTavernCharacterBindingsSchema } from '../adapters';
import { admitWorkshopTavernSnapshotSize } from './snapshot-admission';
import { builtinMembership } from '@daoyuan/domain/tavern/installation';
import { assertWorldbookSourceCoverage } from './plan-materialization';
import {
  WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS,
  createWorkshopTavernControlEntry,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';
import { controlledCoreRecord } from './kinds';
import type { CoreTargetWrite } from './replacements';

import {
  isControlEntry,
  nextFreeUid,
  targetMaterializationFailure,
  type MaterializedApplySource,
  type MaterializedApplyTarget,
  type FailureReason,
} from './support';
import {
  createSnapshotProjection,
  findWorldbook,
  inventoryMaps,
  type CaptureRecord,
} from './inventory';

export type PreparedPlan = Readonly<{
  previewId: string;
  capture: CaptureRecord;
  plan: WorkshopTavernApplyPlan;
  registry: WorkshopDymodVerifiedRegistryAuthority;
  source: MaterializedApplySource;
  target: MaterializedApplyTarget;
  coreTargets: readonly CoreTargetWrite[];
  planHash: string;
}>;

type ApplyReadbackScope = Readonly<{
  managedName: string;
  compareManagedRegexBodies: boolean;
  cardScripts: ReadonlyMap<string, string>;
  cardRegexes: readonly Readonly<{
    sourceId: string;
    identity: Readonly<{ id: string; scriptName: string }>;
  }>[];
  primaryWorldbooks: readonly Readonly<{
    sourceId: string;
    worldbookName: string;
    uid: number;
  }>[];
  /** Built-in records the plan's replacements target, by stable target key. */
  coreTargets: readonly Readonly<{
    key: string;
    locator: Readonly<{ kind: 'script'; id: string }>
      | Readonly<{ kind: 'regex'; id: string; scriptName: string }>
      | Readonly<{ kind: 'worldbook'; worldbookName: string; uid: number }>;
  }>[];
}>;

type NormalizedApplyState = Readonly<{
  characterId: string;
  blocked: boolean;
  bindings: CapturedWorkshopTavernState['bindings'];
  managedWorldbook: Readonly<{
    name: string;
    entries: readonly WorkshopTavernHostWorldbookEntry[];
  }> | null;
  workshopRegexes: readonly Pick<WorkshopTavernObservedRegexV1, 'id' | 'scriptName' | 'enabled'>[];
  /**
   * Managed scripts in collection order without the state running scripts
   * rewrite, so a script that starts and changes its own data, buttons or
   * info does not make a confirmed write look stale or unverified.
   */
  workshopScripts: readonly unknown[];
  cardScripts: readonly Readonly<{ sourceId: string; script: unknown }>[];
  cardRegexes: readonly Readonly<{
    sourceId: string;
    regex: WorkshopTavernObservedRegexV1;
  }>[];
  primaryWorldbooks: readonly Readonly<{
    sourceId: string;
    worldbookName: string;
    uid: number;
    entry: WorkshopTavernHostWorldbookEntry;
  }>[];
  /** The content Workshop controls on each built-in replacement target. */
  coreTargets: readonly Readonly<{ key: string; content: unknown }>[];
}>;

export type PreparedRecord = PreparedPlan & Readonly<{
  scope: ApplyReadbackScope;
  sourceState: NormalizedApplyState;
  targetState: NormalizedApplyState;
  /**
   * Shared by this operation's admissions while their snapshots are still
   * held: preparation, fresh preflight and the fresh target. Final capture
   * measures alone, so no earlier read's text outlives the writes.
   */
  snapshotLengths: CanonicalJsonStringLengths;
}>;

export type ApplyReadbackSlot = Exclude<WorkshopTavernApplyReadbackSlot, 'installations'>;
type ApplyReadbackValueShape = ApplyReadbackDifference['observed'];

type ApplyReadbackDifferences = Readonly<{
  differences: readonly ApplyReadbackDifference[];
  /** More differences exist than are listed, or locating them stopped early. */
  truncated: boolean;
}>;

export class WorkshopTavernApplyReadbackMismatchError extends TypeError {
  readonly _tag = 'WorkshopTavernApplyReadbackMismatchError';
  // Present only when differences were located; absence means not computed.
  declare readonly differences?: ApplyReadbackDifferences['differences'];
  declare readonly differencesTruncated?: boolean;
  /** For the `blocked` slot: the final snapshot's notice codes, which say why. The wire carries them too. */
  declare readonly blockedReasons?: readonly string[];

  constructor(
    readonly slot: ApplyReadbackSlot,
    readonly reason: Extract<
      FailureReason,
      'readback-mismatch' | 'readback-uncomparable' | 'readback-unreadable'
    >,
    message: string,
    options?: ErrorOptions,
    located?: ApplyReadbackDifferences,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernApplyReadbackMismatchError';
    if (located !== undefined) {
      Object.assign(this, {
        differences: located.differences,
        differencesTruncated: located.truncated,
      });
    }
  }
}

function buildLedger(prepared: PreparedPlan): WorkshopTavernInstallationLedger {
  return {
    kind: 'installation-ledger',
    ...builtinMembership(prepared.target),
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    registry: prepared.registry.identity,
    planHash: prepared.planHash,
    packages: prepared.target.packages,
    replacements: prepared.target.replacements,
  };
}

/** The native encoder joins retained host-only fields by UID. */
function uniqueWorldbookUids(entries: readonly WorkshopTavernHostWorldbookEntry[]): Set<number> {
  const uids = new Set(entries.map(({ uid }) => uid));
  if (uids.size !== entries.length) {
    targetMaterializationFailure(
      'worldbook',
      'target-worldbook-entry-not-writable',
      'Managed Worldbook contains duplicate entry UIDs',
    );
  }
  return uids;
}

function buildManagedWorldbook(
  prepared: PreparedPlan,
): readonly WorkshopTavernHostWorldbookEntry[] {
  const { capture, target } = prepared;
  const existing = capture.managedWorldbook;
  const entries = target.worldbookEntries.map(({ entry }) => {
    const { extra: _extra, ...body } = entry;
    if (!workshopTavernWorldbookEntrySchemaV2.safeParse(body).success) {
      targetMaterializationFailure(
        'worldbook',
        'target-worldbook-entry-not-writable',
        'Target Worldbook entry cannot be written exactly',
      );
    }
    return entry;
  });
  let bindingUid: number;
  let ledgerUid: number;
  if (existing) {
    bindingUid = existing.bindingEntry.uid;
    ledgerUid = existing.ledgerEntry.uid;
  } else {
    const used = uniqueWorldbookUids(entries);
    bindingUid = nextFreeUid(used);
    ledgerUid = nextFreeUid(used);
  }
  const binding: WorkshopTavernCharacterBindingV1 = {
    kind: 'character-binding',
    installationId: prepared.capture.installationId,
    characterId: prepared.capture.characterId,
  };
  // A rewritten Ledger entry carries no selection sidecar an earlier runtime left.
  const ledgerEntry = createWorkshopTavernControlEntry('ledger', ledgerUid, buildLedger(prepared));
  const plannedEntries = [
    ...entries,
    createWorkshopTavernControlEntry('binding', bindingUid, binding),
    ledgerEntry,
  ];
  if (existing) uniqueWorldbookUids(plannedEntries);
  return Object.freeze(plannedEntries);
}

function requireUniqueRegexLocator(
  capture: CaptureRecord,
  locator: Readonly<{ id: string; scriptName: string }>,
): WorkshopTavernObservedRegexV1 {
  const match = capture.characterRegexCapture.byId.get(locator.id)?.regex;
  if (!match || match.scriptName !== locator.scriptName) throw new TypeError('Regex target locator is ambiguous');
  return match;
}

export function createApplyReadbackScope(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
  source: MaterializedApplySource,
  target: MaterializedApplyTarget,
  writes: readonly CoreTargetWrite[],
): ApplyReadbackScope {
  const packageRegexIds = new Set(source.regexes.map(({ regex }) => regex.id));
  const cardRegexes = plan.source.cardRegexes.map((state) => {
    const sourceRef = capture.sources.get(state.sourceId);
    const current = requireUniqueRegexLocator(
      capture,
      state.sourceIdentity,
    );
    if (
      sourceRef?.kind !== 'regex'
      || sourceRef.regexId !== state.sourceIdentity.id
      || packageRegexIds.has(current.id)
      || current.enabled !== state.enabled
    ) {
      throw new TypeError('Card Regex source does not match the captured plan');
    }
    return Object.freeze({
      sourceId: state.sourceId,
      identity: state.sourceIdentity,
    });
  });
  const scripts = capture.locators.scripts;
  const cardScripts = new Map<string, string>();
  for (const state of plan.source.cardScripts) {
    const ref = capture.sources.get(state.sourceId);
    const script = ref?.kind === 'script' && scripts.byId.get(ref.scriptId);
    if (!script || script.enabled !== state.enabled
      || capture.inventory?.managedScripts.has(script.id)) {
      throw new TypeError('Card script source does not match the captured plan');
    }
    cardScripts.set(state.sourceId, script.id);
  }
  const physicalPrimaryTargets = new Set<string>();
  const primaryWorldbooks = plan.source.primaryWorldbooks.map((state) => {
    const sourceRef = capture.sources.get(state.sourceId);
    if (
      sourceRef?.kind !== 'worldbook'
      || sourceRef.source !== 'primary'
    ) {
      throw new TypeError('Primary Worldbook source is not captured');
    }
    const key = `${sourceRef.worldbookName}\u0000${sourceRef.uid}`;
    const entry = capture.locators.primaryEntry(sourceRef.worldbookName, sourceRef.uid);
    if (physicalPrimaryTargets.has(key) || entry?.enabled !== state.enabled) {
      throw new TypeError('Primary Worldbook source does not match the plan');
    }
    physicalPrimaryTargets.add(key);
    return Object.freeze({
      sourceId: state.sourceId,
      worldbookName: sourceRef.worldbookName,
      uid: sourceRef.uid,
    });
  });
  const coreTargets = writes.map(({ key, record }) => Object.freeze({
    key,
    locator: record.kind === 'script'
      ? { kind: 'script' as const, id: record.script.id }
      : record.kind === 'regex'
      ? { kind: 'regex' as const, id: record.regex.id, scriptName: record.regex.scriptName }
      : { kind: 'worldbook' as const, worldbookName: record.worldbookName, uid: record.entry.uid },
  }));
  const compareManagedRegexBodies = cardRegexes.length > 0
    || source.regexes.some(({ regex }) => !target.regexIds.has(regex.id))
    || target.regexes.some(({ mutation }) => mutation !== 'none')
    || regexOrderChanged(capture.state.regexes, target.regexIds);
  return Object.freeze({
    compareManagedRegexBodies,
    managedName: target.managedName,
    cardScripts,
    cardRegexes: Object.freeze(cardRegexes),
    primaryWorldbooks: Object.freeze(primaryWorldbooks),
    coreTargets: Object.freeze(coreTargets),
  });
}

export function normalizeApplyState(
  capture: CaptureRecord,
  scope: ApplyReadbackScope,
): NormalizedApplyState {
  return Object.freeze({
    characterId: capture.characterId,
    blocked: finalReadbackSlotReaders.blocked(capture),
    bindings: finalReadbackSlotReaders.bindings(capture),
    managedWorldbook: finalReadbackSlotReaders.managedWorldbook(capture, scope),
    workshopRegexes: finalReadbackSlotReaders.workshopRegexes(capture, scope),
    workshopScripts: finalReadbackSlotReaders.workshopScripts(capture),
    cardScripts: finalReadbackSlotReaders.cardScripts(capture, scope),
    cardRegexes: finalReadbackSlotReaders.cardRegexes(capture, scope),
    primaryWorldbooks: finalReadbackSlotReaders.primaryWorldbooks(capture, scope),
    coreTargets: finalReadbackSlotReaders.coreTargets(capture, scope, 'preflight'),
  });
}

function managedRegexReadback(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  scope: ApplyReadbackScope,
): NormalizedApplyState['workshopRegexes'] {
  // Retain ownership, order and switches even when the plan leaves Regex bodies alone.
  return scope.compareManagedRegexBodies
    ? regexes
    : regexes.map(({ id, scriptName, enabled }) => ({ id, scriptName, enabled }));
}

export function buildTargetState(
  prepared: PreparedPlan,
  sourceState: NormalizedApplyState,
  scope: ApplyReadbackScope,
): NormalizedApplyState {
  const sourceScripts = new Map(sourceState.cardScripts.map((entry) => [entry.sourceId, entry]));
  const sourcePrimary = new Map(sourceState.primaryWorldbooks.map((entry) => (
    [entry.sourceId, entry] as const
  )));
  const rewrites = coreWorldbookRewrites(prepared);
  const primaryWorldbooks = prepared.plan.target.primaryWorldbooks.map((state) => {
    const source = sourcePrimary.get(state.sourceId);
    if (source === undefined) {
      throw new TypeError('Primary Worldbook target has no source');
    }
    // An entry a replacement rewrites reads back with its expected body.
    const rewritten = rewrites.get(source.worldbookName)?.get(source.uid);
    return Object.freeze({
      ...source,
      entry: Object.freeze({
        ...(rewritten === undefined
          ? source.entry
          : { ...rewritten, name: workshopWorldbookTitle(rewritten.name) }),
        enabled: state.enabled,
      }),
    });
  });
  const candidateBindings = prepared.capture.managedWorldbook?.bound === true
    ? prepared.capture.state.bindings
    : {
        ...prepared.capture.state.bindings,
        additional: [
          ...prepared.capture.state.bindings.additional.filter(
            (name) => name !== prepared.target.managedName,
          ),
          prepared.target.managedName,
        ],
      };
  const parsedBindings = workshopTavernCharacterBindingsSchema.safeParse(
    candidateBindings,
  );
  if (!parsedBindings.success) {
    targetMaterializationFailure(
      'worldbook-bindings',
      'target-bindings-not-writable',
      'Target character Worldbook bindings cannot be written exactly',
    );
  }
  const targetBindings = parsedBindings.data;
  const existing = prepared.capture.managedWorldbook;
  const managedWorldbook = sourceState.managedWorldbook;
  // A switch-only apply can leave the existing book and ledger at their
  // current revision when none of the data they own needs to change.
  const keepManagedWorldbook = existing?.bound === true && managedWorldbook !== null
    && canonicalJsonEquals(builtinMembership(existing.ledger), builtinMembership(prepared.target))
    && canonicalJsonEquals(existing.ledger.registry, prepared.registry.identity)
    && canonicalJsonEquals(existing.ledger.packages, prepared.target.packages)
    && canonicalJsonEquals(existing.ledger.replacements, prepared.target.replacements)
    && canonicalJsonEquals(prepared.source.packages, prepared.target.packages)
    && prepared.target.regexes.every(({ mutation }) => mutation === 'none')
    && prepared.target.scripts.every(({ mutation }) => mutation === 'none')
    && canonicalJsonEquals(
      managedWorldbook.entries.filter((entry) => !isControlEntry(entry)),
      prepared.target.worldbookEntries.map(({ entry }) => entry),
    );
  const sourceRegexes = new Map(sourceState.cardRegexes.map(entry => [entry.sourceId, entry.regex]));
  const scripts = coreScriptRewrites(prepared.coreTargets);
  const scriptSwitches = new Map(prepared.plan.target.cardScripts.map(
    state => [scope.cardScripts.get(state.sourceId), state.enabled],
  ));
  const regexes = new Map(prepared.coreTargets.flatMap(({ written }) =>
    written?.kind === 'regex' ? [[written.regex.id, written.regex] as const] : []));
  return Object.freeze({
    characterId: prepared.capture.characterId,
    blocked: false,
    bindings: targetBindings,
    managedWorldbook: keepManagedWorldbook ? managedWorldbook : Object.freeze({
      name: prepared.target.managedName,
      entries: buildManagedWorldbook(prepared),
    }),
    workshopRegexes: managedRegexReadback(prepared.target.regexes.map(({ regex }) => regex), scope),
    workshopScripts: Object.freeze(targetScriptOrder(prepared).map(
      omitTavernHelperScriptRuntimeStateV1,
    )),
    cardScripts: Object.freeze(prepared.plan.target.cardScripts.map((state) => {
      const source = sourceScripts.get(state.sourceId);
      if (!source || typeof source.script !== 'object' || source.script === null) throw new TypeError('Card script target has no source');
      const id = scope.cardScripts.get(state.sourceId);
      const script = id === undefined ? source.script : scripts.get(id) ?? source.script;
      return { sourceId: state.sourceId, script: omitTavernHelperScriptRuntimeStateV1({ ...script, enabled: state.enabled }) };
    })),
    cardRegexes: Object.freeze(prepared.plan.target.cardRegexes.map((state) => {
      const source = sourceRegexes.get(state.sourceId);
      if (source === undefined) throw new TypeError('Card Regex target has no source');
      const written = regexes.get(source.id);
      return {
        sourceId: state.sourceId,
        regex: { ...(written ?? source), enabled: state.enabled },
      };
    })),
    primaryWorldbooks: Object.freeze(primaryWorldbooks),
    coreTargets: Object.freeze(prepared.coreTargets.map(({ key, written, record }) => {
      const target = written ?? record;
      if (target.kind !== 'script') return { key, content: controlledCoreRecord(target) };
      const { script } = target;
      const enabled = scriptSwitches.get(script.id) ?? script.enabled;
      return { key, content: omitTavernHelperScriptRuntimeStateV1({ ...script, enabled }) };
    })),
  });
}

function coreScriptRewrites(coreTargets: readonly CoreTargetWrite[]) {
  return new Map(coreTargets.flatMap(({ written }) =>
    written?.kind === 'script' ? [[written.script.id, written.script] as const] : []));
}

/**
 * Reject an unreadable installation before confirming or submitting any write.
 * The projection applies the same mutations the apply submits to `capture`,
 * so it cannot disagree with them about what the write leaves.
 */
export function buildCapacityCheckedMutations(
  prepared: PreparedRecord,
  createOpaqueId: () => string,
  capture: CaptureRecord = prepared.capture,
) {
  const { target, targetState } = prepared;
  const kept = targetState.managedWorldbook === prepared.sourceState.managedWorldbook
    ? prepared.capture.managedWorldbook
    : null;
  const ledger = kept?.ledger ?? buildLedger(prepared);
  const regexMutation = buildRegexMutation(prepared, capture);
  const removedRegexIds = new Set(regexMutation.removals.map(({ expected }) => expected.id));
  const regexUpdates = new Map(regexMutation.updates.flatMap((update) => (
    update.expected === null ? [] : [[update.expected.id, update] as const]
  )));
  const scriptMutation = buildScriptMutation(prepared, capture);
  const removedScriptIds = new Set(scriptMutation?.removals);
  const scriptUpdates = new Map(scriptMutation?.updates.map((update) => (
    [update.kind === 'enabled' ? update.id : update.script.id, update] as const
  )));
  const primarySwitches = primaryWorldbookChanges(prepared, capture);
  const snapshot = createSnapshotProjection({
    ...capture.state,
    bindings: targetState.bindings,
    worldbooks: [
      ...capture.state.worldbooks.filter(({ name }) => name !== target.managedName)
        .map(({ name, entries }) => {
          const changes = new Map(primarySwitches.get(name)?.map((change) => [change.uid, change]));
          return {
            name,
            entries: entries.map((entry) => {
              const change = changes.get(entry.uid);
              return change === undefined ? entry : { ...(change.entry ?? entry), enabled: change.enabled };
            }),
          };
        }),
      targetState.managedWorldbook!,
    ],
    // Order does not change records or bytes; only membership and content do.
    regexes: [
      ...capture.state.regexes.flatMap((regex) => {
        if (removedRegexIds.has(regex.id)) return [];
        const update = regexUpdates.get(regex.id);
        if (update === undefined) return [regex];
        return [update.kind === 'enabled' ? { ...regex, enabled: update.enabled } : update.regex];
      }),
      ...regexMutation.updates.flatMap((update) => (
        update.kind === 'content' && update.expected === null ? [update.regex] : []
      )),
    ],
    scriptTrees: [
      ...capture.state.scriptTrees.flatMap((item): CapturedWorkshopTavernState['scriptTrees'][number][] => {
        if (item.kind !== 'script') return [item];
        if (removedScriptIds.has(item.script.id)) return [];
        const update = scriptUpdates.get(item.script.id);
        if (update === undefined) return [item];
        // A switch keeps fresh Helper runtime data/info/buttons, as the writer does.
        return [{ kind: 'script', script: update.kind === 'content'
          ? update.script : { ...item.script, enabled: update.enabled } }];
      }),
      ...(scriptMutation?.updates ?? []).flatMap((update) => (
        update.kind === 'content' && !update.existing ? [{ kind: 'script' as const, script: update.script }] : []
      )),
    ],
    scriptIds: [...capture.state.scriptIds.filter(id => !removedScriptIds.has(id)),
      ...(scriptMutation?.updates ?? []).flatMap(update => update.kind === 'content' && !update.existing ? [update.script.id] : [])],
    // Final capture admits these optional scopes only after required content.
    externalRegexes: [],
    unusableItems: capture.state.unusableItems.filter(({ scope }) => (
      scope === 'primaryWorldbook' || scope === 'characterRegexes'
    )),
    coverage: { ...capture.state.coverage, globalRegexes: false, presetRegexes: false },
  }, {
    name: target.managedName,
    ledger,
  }, inventoryMaps(ledger), createOpaqueId(), new Map(), createOpaqueId, capture.snapshot.diagnostics);
  admitWorkshopTavernSnapshotSize(snapshot, 'target-materialization', prepared.snapshotLengths);
  const primaryWrites = [...primarySwitches].filter(([, changes]) => changes.some(
    change => change.expectedEnabled !== change.enabled || change.entry !== undefined,
  ));
  return { regexMutation, scriptMutation, primaryWrites };
}

function buildRegexMutation(
  prepared: PreparedRecord,
  capture: CaptureRecord,
): WorkshopTavernCharacterRegexMutation {
  const removals = prepared.source.regexes
    .filter(({ regex }) => !prepared.target.regexIds.has(regex.id))
    .map(({ regex }) => requireUniqueRegexLocator(capture, regex));
  const updates: WorkshopTavernCharacterRegexMutation['updates'][number][] = [];
  const targetCardRegexes = new Map(prepared.plan.target.cardRegexes.map(
    (state) => [state.sourceId, state] as const,
  ));
  const switches = new Map<string, boolean>();
  for (const source of prepared.plan.source.cardRegexes) {
    const target = targetCardRegexes.get(source.sourceId);
    if (target === undefined) {
      throw new TypeError('Card Regex target is unavailable');
    }
    switches.set(source.sourceIdentity.id, target.enabled);
  }
  // A built-in Regex a replacement rewrites is written once, in place, with
  // the switch the plan leaves it: its live one unless the plan flips it.
  const written = new Set<string>();
  for (const { record, written: rewrite } of prepared.coreTargets) {
    if (record.kind !== 'regex' || rewrite?.kind !== 'regex') continue;
    const expected = requireUniqueRegexLocator(capture, record.regex);
    written.add(expected.id);
    updates.push({
      kind: 'content',
      expected,
      preserveUnknownFields: true,
      regex: { ...rewrite.regex, enabled: switches.get(expected.id) ?? expected.enabled },
    });
  }
  for (const source of prepared.plan.source.cardRegexes) {
    if (written.has(source.sourceIdentity.id)) continue;
    const expected = requireUniqueRegexLocator(
      capture,
      source.sourceIdentity,
    );
    const enabled = switches.get(expected.id)!;
    if (expected.enabled === enabled) continue;
    updates.push({ kind: 'enabled', expected, enabled });
  }
  for (const target of prepared.target.regexes) {
    if (target.mutation === 'none') continue;
    if (target.mutation === 'enabled') {
      if (!target.expected) {
        throw new TypeError('Regex switch target is unavailable');
      }
      updates.push({
        kind: 'enabled',
        expected: target.expected,
        enabled: target.regex.enabled,
      });
      continue;
    }
    updates.push({
      kind: 'content',
      expected: target.expected,
      preserveUnknownFields: false,
      regex: target.regex,
    });
  }
  return Object.freeze({
    capture: capture.characterRegexCapture,
    removals: Object.freeze(removals.map((expected) => ({ expected }))),
    updates: Object.freeze(updates),
    managedOrderIds: Object.freeze([...prepared.target.regexIds]),
  });
}

function capturedManagedScripts(
  capture: CaptureRecord,
): readonly WorkshopTavernObservedScriptV1[] {
  return capture.inventory ? Array.from(capture.inventory.managedScripts.values()) : [];
}

/**
 * The managed scripts a confirmed write leaves, in collection order: stored
 * scripts stay where they are and new ones follow, as the host writer places
 * them. An interrupted install's script is stored but not yet managed.
 */
function targetScriptOrder(
  prepared: PreparedPlan,
): readonly WorkshopTavernObservedScriptV1[] {
  return [
    ...Array.from(prepared.capture.locators.scripts.byId.keys()).flatMap((id) => {
      const target = prepared.target.scriptsById.get(id);
      return target === undefined ? [] : [target];
    }),
    ...prepared.target.scripts
      .filter(({ expected }) => expected === null)
      .map(({ script }) => script),
  ];
}

/** Null when the plan touches no script, so the collection is not read for a write. */
function buildScriptMutation(
  prepared: PreparedRecord,
  capture: CaptureRecord,
): WorkshopTavernCharacterScriptMutation | null {
  const rewrites = coreScriptRewrites(prepared.coreTargets);
  if (rewrites.size === 0 && prepared.source.scripts.length === 0 && prepared.target.scripts.length === 0
    && prepared.plan.target.cardScripts.length === 0) {
    return null;
  }
  const scriptCapture = capture.characterScriptCapture;
  if (scriptCapture === null) {
    throw new TypeError('Character script collection is unavailable');
  }
  const mutation: WorkshopTavernCharacterScriptMutation = Object.freeze({
    target: scriptCapture.target,
    expectedRawTrees: scriptCapture.rawTrees,
    removals: Object.freeze(prepared.source.scripts
      .filter(({ script }) => !prepared.target.scriptsById.has(script.id))
      .map(({ script }) => script.id)),
    updates: Object.freeze([...prepared.plan.target.cardScripts.flatMap((state) => {
      const id = prepared.scope.cardScripts.get(state.sourceId);
      if (!id) throw new TypeError('Card script target has no captured source');
      const rewrite = rewrites.get(id);
      if (rewrite) {
        rewrites.set(id, { ...rewrite, enabled: state.enabled });
        return [];
      }
      const current = capture.locators.scripts.byId.get(id);
      return current?.enabled === state.enabled ? [] : [{ kind: 'enabled' as const, id, enabled: state.enabled }];
    }), ...Array.from(rewrites.values(), script => ({ kind: 'content' as const, existing: true, script })), ...prepared.target.scripts.flatMap(
      (target): WorkshopTavernCharacterScriptMutation['updates'][number][] => {
        if (target.mutation === 'none') return [];
        return target.mutation === 'enabled'
          ? [{ kind: 'enabled', id: target.script.id, enabled: target.script.enabled }]
          : [{ kind: 'content', existing: target.expected !== null, script: target.script }];
      },
    )]),
  });
  if (scriptMutationChangesState(mutation)) {
    assertScriptsWritable(scriptCapture, {
      ids: mutation.updates.flatMap((update) => update.kind === 'content' && !update.existing ? [update.script.id] : []),
      occupied: new Set([...capture.state.scriptIds, ...scriptCapture.hostScriptIds]),
    });
  }
  return mutation;
}

/**
 * Whether the captured script collection may be written, decided before any
 * write of a plan: the owner's writer refuses these states too, but only once
 * the writes that precede it have landed. `added` names new script IDs.
 */
export function assertScriptsWritable(
  capture: WorkshopTavernCharacterScriptCapture,
  added: Readonly<{ ids: readonly string[]; occupied: ReadonlySet<string> }> = { ids: [], occupied: new Set() },
): void {
  // Saving the scripts again would not help: Helper's next save could still
  // reach the other card, so this refusal comes first.
  if (capture.helperIdentifiesCharacter === false) {
    targetMaterializationFailure('character-scripts', 'character-scripts-namesake',
      'Tavern Helper keys character scripts by display name, which another character shares');
  }
  if (capture.containerWritable === false) {
    targetMaterializationFailure('character-scripts', 'target-scripts-not-writable',
      'Tavern Helper character settings are stored as an entry list that a script write would replace');
  }
  if (!capture.synchronized) {
    const { synchronization } = capture;
    targetMaterializationFailure('character-scripts', 'character-scripts-unsynchronized',
      synchronization === undefined || synchronization.loaded === 'compared'
        ? 'Stored and loaded script state differ; native activation could overwrite an unsaved edit'
        : 'Loaded script state is unreadable; native activation could overwrite an unsaved edit',
      undefined,
      synchronization === undefined ? undefined : { kind: 'script-synchronization', ...synchronization });
  }
  if (added.ids.some((id) => !capture.hostScriptIdsComplete || added.occupied.has(id))) {
    targetMaterializationFailure('character-scripts', 'target-scripts-not-writable',
      'The new script ID cannot be reserved against the complete host inventory');
  }
  if (!capture.activationSafe) {
    targetMaterializationFailure('character-scripts', 'target-scripts-not-writable',
      'Tavern Helper cannot activate the target while preserving an unparseable stored item');
  }
}

export function scriptMutationChangesState(
  mutation: WorkshopTavernCharacterScriptMutation,
): boolean {
  return mutation.removals.length > 0 || mutation.updates.length > 0;
}

/** The target ID set keeps the order established during materialization. */
function regexOrderChanged(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  desired: ReadonlySet<string>,
): boolean {
  if (desired.size === 0) return false;
  const order = desired.values();
  for (const { id } of regexes) {
    if (desired.has(id) && order.next().value !== id) return true;
  }
  return !order.next().done;
}

export function regexMutationChangesState(
  mutation: WorkshopTavernCharacterRegexMutation,
  target: MaterializedApplyTarget,
): boolean {
  return mutation.removals.length > 0 || mutation.updates.length > 0
    || regexOrderChanged(mutation.capture.regexes, target.regexIds);
}

/** What changed since the preview, so the plan it confirmed cannot be applied. */
export type PreflightMismatch = Readonly<{
  reason:
    | 'bundle-bindings-changed'
    | 'installation-changed'
    | 'ledger-revision-changed'
    | 'source-state-changed'
    /** A source outside the plan now claims an entry of its packages. */
    | 'source-coverage-changed'
    | 'target-regex-occupied'
    | 'target-regex-unusable'
    | 'target-script-changed';
  field: NonNullable<WorkshopTavernFailureDiagnostic['field']>;
  /** The failed comparison, which names a closer field. */
  cause?: unknown;
}>;

/** Null when the fresh capture still is what the preview was built from. */
export function preflightMismatch(
  prepared: PreparedRecord,
  preflight: CaptureRecord,
): PreflightMismatch | null {
  if (prepared.plan.target.installedBuiltinDlcs && !bundleBindingsUnchanged(prepared.capture, preflight)) {
    return { reason: 'bundle-bindings-changed', field: 'primary-worldbooks' };
  }
  if (preflight.installationId !== prepared.capture.installationId) {
    return { reason: 'installation-changed', field: 'worldbook-bindings' };
  }
  if (preflight.expectedRevision !== prepared.capture.expectedRevision) {
    return { reason: 'ledger-revision-changed', field: 'worldbook-control-entry' };
  }
  try {
    assertCaptureMatchesState(prepared.sourceState, preflight, prepared.scope, 'preflight');
  } catch (cause) {
    return { reason: 'source-state-changed', field: 'snapshot', cause };
  }
  try {
    assertWorldbookSourceCoverage(preflight, prepared.plan.target.packages, prepared.source.worldbookEntries);
  } catch (cause) {
    return { reason: 'source-coverage-changed', field: 'worldbook', cause };
  }
  if (prepared.target.regexes.some(({ regex, expected }) => (
    expected === null && preflight.characterRegexCapture.byId.has(regex.id)
  ))) return { reason: 'target-regex-occupied', field: 'character-regex' };
  // The managed source state leaves out a script an interrupted install
  // stored, so compare what every target ID holds, in collection order.
  const targetScripts = ({ locators }: CaptureRecord) => Array.from(locators.scripts.byId)
    .filter(([id]) => prepared.target.scriptsById.has(id))
    .map(([id, script]) => [id, omitTavernHelperScriptRuntimeStateV1(script)]);
  if (!canonicalJsonEquals(targetScripts(preflight), targetScripts(prepared.capture))) {
    return { reason: 'target-script-changed', field: 'character-scripts' };
  }
  // An unreadable twin still occupies its physical locator. Optional
  // observations outside the write set do not make a plan stale.
  const regexIds = new Set([
    ...prepared.target.regexIds,
    ...prepared.scope.cardRegexes.map(({ identity }) => identity.id),
  ]);
  return preflight.state.unusableItems.some(({ scope, id }) => (
    scope === 'characterRegexes' && typeof id === 'string' && regexIds.has(id)
  )) ? { reason: 'target-regex-unusable', field: 'character-regex' } : null;
}

/** The primary Worldbook entries built-in replacements rewrite in place, by book and UID. */
function coreWorldbookRewrites(
  prepared: PreparedPlan,
): ReadonlyMap<string, ReadonlyMap<number, WorkshopTavernHostWorldbookEntry>> {
  const byWorldbook = new Map<string, Map<number, WorkshopTavernHostWorldbookEntry>>();
  for (const { written } of prepared.coreTargets) {
    if (written?.kind !== 'worldbook') continue;
    const entries = byWorldbook.get(written.worldbookName) ?? new Map<number, WorkshopTavernHostWorldbookEntry>();
    entries.set(written.entry.uid, written.entry);
    byWorldbook.set(written.worldbookName, entries);
  }
  return byWorldbook;
}

/**
 * Each primary Worldbook's planned changes: switches, and the entries a
 * replacement rewrites in place with the switch the plan leaves them (their
 * live one unless the plan flips it). One save per book carries both.
 */
function primaryWorldbookChanges(
  prepared: PreparedRecord,
  fresh: CaptureRecord,
): ReadonlyMap<string, readonly WorkshopTavernWorldbookEnabledChange[]> {
  const byWorldbook = new Map<
    string,
    Map<number, boolean | undefined>
  >();
  const targetBySourceId = new Map(
    prepared.plan.target.primaryWorldbooks.map((state) => (
      [state.sourceId, state] as const
    )),
  );
  for (const source of prepared.scope.primaryWorldbooks) {
    const target = targetBySourceId.get(source.sourceId);
    if (target === undefined) {
      throw new TypeError('Primary Worldbook target disappeared');
    }
    const switches = byWorldbook.get(source.worldbookName)
      ?? new Map<number, boolean | undefined>();
    switches.set(source.uid, target.enabled);
    byWorldbook.set(source.worldbookName, switches);
  }
  const rewrites = coreWorldbookRewrites(prepared);
  for (const [name, entries] of rewrites) {
    const switches = byWorldbook.get(name) ?? new Map<number, boolean | undefined>();
    for (const uid of entries.keys()) if (!switches.has(uid)) switches.set(uid, undefined);
    byWorldbook.set(name, switches);
  }
  return new Map([...byWorldbook].map(([name, switches]) => {
    return [
      name,
      [...switches].map(([uid, planned]) => {
        const current = fresh.locators.primaryEntry(name, uid);
        if (!current) throw new TypeError('Primary Worldbook target is ambiguous');
        const expectedEnabled = current.enabled;
        const enabled = planned ?? expectedEnabled;
        const entry = rewrites.get(name)?.get(uid);
        return entry === undefined
          ? { uid, expectedEnabled, enabled }
          : { uid, expectedEnabled, enabled, entry: { ...entry, enabled } };
      }),
    ] as const;
  }));
}

const finalReadbackSlotReaders = Object.freeze({
  blocked: (capture: CaptureRecord): boolean => capture.blocked,
  bindings: (capture: CaptureRecord) => capture.state.bindings,
  managedWorldbook: (capture: CaptureRecord, scope: ApplyReadbackScope) => {
    const managed = findWorldbook(capture.state, scope.managedName);
    return managed === undefined
      ? null
      : Object.freeze({ name: managed.name, entries: managed.entries });
  },
  workshopRegexes: (capture: CaptureRecord, scope: ApplyReadbackScope) => managedRegexReadback(
    capture.locators.workshopRegexes,
    scope,
  ),
  workshopScripts: (capture: CaptureRecord) => Object.freeze(
    capturedManagedScripts(capture).map(omitTavernHelperScriptRuntimeStateV1),
  ),
  cardScripts: (capture: CaptureRecord, scope: ApplyReadbackScope) => Object.freeze(
    Array.from(scope.cardScripts, ([sourceId, scriptId]) => {
      const script = capture.locators.scripts.byId.get(scriptId);
      if (!script) throw new TypeError('Card script readback is ambiguous');
      return { sourceId, script: omitTavernHelperScriptRuntimeStateV1(script) };
    }),
  ),
  cardRegexes: (capture: CaptureRecord, scope: ApplyReadbackScope) => Object.freeze(
    scope.cardRegexes.map(({ sourceId, identity }) => ({
      sourceId,
      regex: requireUniqueRegexLocator(capture, identity),
    })),
  ),
  coreTargets: (
    capture: CaptureRecord,
    scope: ApplyReadbackScope,
    stage: 'preflight' | 'readback' = 'readback',
  ) => Object.freeze(
    scope.coreTargets.map(({ key, locator }) => {
      if (locator.kind === 'script') {
        const script = capture.locators.scripts.byId.get(locator.id);
        if (!script) throw new TypeError('Built-in script readback is ambiguous');
        // Preflight protects the whole captured body. After activation the
        // script may have changed its own data, info or buttons.
        return { key, content: stage === 'preflight' ? script : omitTavernHelperScriptRuntimeStateV1(script) };
      }
      if (locator.kind === 'regex') {
        return {
          key,
          content: controlledCoreRecord({ kind: 'regex', regex: requireUniqueRegexLocator(capture, locator) }),
        };
      }
      const entry = capture.locators.primaryEntry(locator.worldbookName, locator.uid);
      if (!entry) throw new TypeError('Built-in replacement target readback is ambiguous');
      return {
        key,
        content: controlledCoreRecord({ kind: 'worldbook', worldbookName: locator.worldbookName, entry }),
      };
    }),
  ),
  primaryWorldbooks: (capture: CaptureRecord, scope: ApplyReadbackScope) => Object.freeze(
    scope.primaryWorldbooks.map((source) => {
      const entry = capture.locators.primaryEntry(source.worldbookName, source.uid);
      if (!entry) throw new TypeError('Primary Worldbook readback is ambiguous');
      return {
        ...source,
        entry: { ...entry, name: workshopWorldbookTitle(entry.name) },
      };
    }),
  ),
});

const finalReadbackSlotComparisons = [
  { slot: 'blocked', key: 'blocked' },
  { slot: 'bindings', key: 'bindings' },
  { slot: 'managed-worldbook', key: 'managedWorldbook' },
  { slot: 'workshop-regexes', key: 'workshopRegexes' },
  { slot: 'workshop-scripts', key: 'workshopScripts' },
  { slot: 'card-scripts', key: 'cardScripts' },
  { slot: 'card-regexes', key: 'cardRegexes' },
  { slot: 'primary-worldbooks', key: 'primaryWorldbooks' },
  { slot: 'replacement-targets', key: 'coreTargets' },
] as const satisfies readonly { slot: Exclude<ApplyReadbackSlot, 'character-id'>; key: keyof typeof finalReadbackSlotReaders }[];

const READBACK_DIFFERENCE_LIMIT = 8;

function readbackValueShape(
  value: unknown,
  present: boolean,
): ApplyReadbackValueShape {
  if (!present) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  switch (typeof value) {
    case 'boolean': return 'boolean';
    case 'number': return 'number';
    case 'string': return 'string';
    case 'object': return 'object';
    default: return 'other';
  }
}

function isReadbackRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Locates where final readback departs from the target for triage. It
 * reports bounded paths, value shapes and lengths, never compared values.
 */
function describeReadbackDifferences(
  slot: ApplyReadbackSlot,
  observed: unknown,
  target: unknown,
): ApplyReadbackDifferences {
  const differences: ApplyReadbackDifference[] = [];
  let truncated = false;
  const record = (
    path: string,
    left: unknown,
    leftPresent: boolean,
    right: unknown,
    rightPresent: boolean,
  ): void => {
    if (differences.length >= READBACK_DIFFERENCE_LIMIT) {
      truncated = true;
      return;
    }
    const length = (value: unknown, present: boolean) => (
      present && (typeof value === 'string' || Array.isArray(value))
        ? value.length
        : undefined
    );
    const observedLength = length(left, leftPresent);
    const targetLength = length(right, rightPresent);
    let firstDifferenceIndex: number | undefined;
    if (leftPresent && rightPresent && typeof left === 'string' && typeof right === 'string') {
      firstDifferenceIndex = 0;
      while (
        firstDifferenceIndex < Math.min(left.length, right.length)
        && left[firstDifferenceIndex] === right[firstDifferenceIndex]
      ) firstDifferenceIndex += 1;
    }
    // A UID pair distinguishes a moved entry from a changed field at the same index.
    const entry = slot === 'managed-worldbook' ? /^\$\.entries\[(\d+)\]/u.exec(path) : null;
    const uid = (book: unknown) => {
      if (!entry || !isReadbackRecord(book) || !Array.isArray(book.entries)) return undefined;
      const row: unknown = book.entries[Number(entry[1])];
      return isReadbackRecord(row) && typeof row.uid === 'number' ? row.uid : undefined;
    };
    differences.push(Object.freeze({
      ...(entry === null ? {} : { observedUid: uid(observed), targetUid: uid(target) }),
      path,
      observed: readbackValueShape(left, leftPresent),
      target: readbackValueShape(right, rightPresent),
      ...(observedLength === undefined ? {} : { observedLength }),
      ...(targetLength === undefined ? {} : { targetLength }),
      ...(firstDifferenceIndex === undefined ? {} : { firstDifferenceIndex }),
    }));
  };
  const visit = (
    path: string,
    left: unknown,
    leftPresent: boolean,
    right: unknown,
    rightPresent: boolean,
    depth: number,
    key: string | null,
    opaque: boolean,
  ): void => {
    if (truncated) return;
    // `===` matches canonical JSON for leaves (-0 equals 0); NaN cannot be canonical.
    if (leftPresent && rightPresent && left === right) return;
    if (leftPresent && rightPresent && depth < WORKSHOP_TAVERN_READBACK_DEPTH) {
      if (Array.isArray(left) && Array.isArray(right)) {
        if (left.length !== right.length) record(path, left, true, right, true);
        for (let index = 0; !truncated && index < Math.min(left.length, right.length); index += 1) {
          visit(`${path}[${index}]`, left[index], true, right[index], true, depth + 1, null, opaque);
        }
        return;
      }
      if (isReadbackRecord(left) && isReadbackRecord(right)) {
        // Only name Workshop's own extra keys. Everything below them is opaque.
        const childOpaque = opaque || key === 'extra';
        const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
        for (const childKey of keys) {
          if (truncated) break;
          const named = !opaque && (key === 'extra'
            ? WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS.some(known => known === childKey)
            : WORKSHOP_TAVERN_DIAGNOSTIC_FIELD_NAME.test(childKey));
          visit(
            named ? `${path}.${childKey}` : `${path}[?]`,
            left[childKey],
            Object.hasOwn(left, childKey),
            right[childKey],
            Object.hasOwn(right, childKey),
            depth + 1,
            childKey,
            childOpaque,
          );
        }
        return;
      }
    }
    record(path, left, leftPresent, right, rightPresent);
  };
  try {
    visit('$', observed, true, target, true, 0, null, false);
  } catch {
    truncated = true;
  }
  return Object.freeze({ differences: Object.freeze(differences), truncated });
}

export function assertFinalReadbackMatchesTarget(
  prepared: Pick<PreparedRecord, 'targetState' | 'scope'>,
  finalCapture: CaptureRecord,
): void {
  assertCaptureMatchesState(prepared.targetState, finalCapture, prepared.scope, 'readback');
}

/** Compares a capture with a normalized state, slot by slot, and names the first slot that differs. */
function assertCaptureMatchesState(
  expected: NormalizedApplyState,
  capture: CaptureRecord,
  scope: ApplyReadbackScope,
  stage: 'preflight' | 'readback',
): void {
  const read = stage === 'preflight' ? 'Apply preflight' : 'Final installation';
  if (capture.characterId !== expected.characterId) {
    throw new WorkshopTavernApplyReadbackMismatchError(
      'character-id',
      'readback-mismatch',
      `${read} verification failed at slot character-id`,
    );
  }
  for (const { slot, key } of finalReadbackSlotComparisons) {
    let observed: unknown;
    try {
      observed = finalReadbackSlotReaders[key](capture, scope, stage);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new WorkshopTavernApplyReadbackMismatchError(
        slot,
        'readback-unreadable',
        `${read} readback failed while reading slot ${slot}: ${message}`,
        { cause: error },
      );
    }
    const target: unknown = expected[key];
    let equal = false;
    let comparisonFailure: unknown;
    let comparisonFailed = false;
    try {
      equal = canonicalJsonEquals(observed, target);
    } catch (error) {
      // Non-JSON on either side cannot verify the target; keep why for triage.
      comparisonFailed = true;
      comparisonFailure = error;
    }
    if (!equal) {
      const located = describeReadbackDifferences(slot, observed, target);
      const first = located.differences[0];
      const location = first === undefined ? '' : ` (first difference at ${first.path})`;
      const mismatch = new WorkshopTavernApplyReadbackMismatchError(
        slot,
        comparisonFailed ? 'readback-uncomparable' : 'readback-mismatch',
        comparisonFailed
          ? `${read} verification could not compare slot ${slot}${location}`
          : `${read} verification failed at slot ${slot}${location}`,
        comparisonFailed ? { cause: comparisonFailure } : undefined,
        located,
      );
      // A boolean difference cannot say why; the snapshot's bounded codes can.
      if (slot === 'blocked') {
        Object.assign(mismatch, {
          blockedReasons: [...new Set(capture.snapshot.diagnostics.map(({ code }) => code))],
        });
      }
      throw mismatch;
    }
  }
}
