import { cardEntryOwner } from '@daoyuan/domain/card-manifest';
import {
  hasWorkshopManagedEntryNamespace,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernResetSummaryV1,
} from '@daoyuan/domain/tavern';
import { collectTavernHelperScriptIdsV1 } from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernWorldbookEnabledChange,
  WorkshopTavernWorldbookProjection,
} from '../../adapters';
import { thrownAsFailure } from '../../shared/host-effect';
import type { createApplyWriter } from '../apply-writer';
import type { WorkshopTavernPinnedCard } from '../bundle-bindings';
import { indexPrimaryEntries, indexScripts } from '../inventory';
import {
  controlledCoreRecord,
  tavernRuntimeEntryKind,
  writtenCoreRecord,
  type CoreCapture,
  type CoreReplacementRecord,
} from '../kinds';
import { WorkshopTavernTargetMaterializationError, domainHash, sha256Hex } from '../support';

import type { ClassifiedInstallationRecord } from './classify';
import { WorkshopTavernMaintenanceRejection } from './handles';
import { WorkshopTavernMaintenanceVerificationError, sameBindings } from './repair-apply';
import { ledgerExtensionReferences, maintenanceFactsDigest, type MaintenanceRead } from './repair-plan';

const RESET_PLAN_HASH_DOMAIN = 'daoyuan.workshop.tavern.installation-reset.v1';
const utf8Encoder = new TextEncoder();

/** A Card Manifest-owned record and the original it is restored to, keeping its live switch. */
type CoreRestore = Readonly<{ record: CoreReplacementRecord; written: CoreReplacementRecord }>;

/**
 * A prepared reset of the current card. It shares the maintenance read,
 * fence and readback conventions with repairs, but never the package
 * resolver: core records return to the Card Manifest originals and every
 * recognized Workshop artifact of the card is removed. Writes run in a fixed
 * order: core restores, Regexes, Scripts, links, then book deletions.
 */
export type MaintenanceResetPlan = Readonly<{
  characterId: string;
  bindings: WorkshopTavernCharacterBindings;
  targetBindings: WorkshopTavernCharacterBindings;
  deletes: readonly string[];
  regexRemovals: readonly WorkshopTavernObservedRegexV1[];
  scriptRemovals: readonly string[];
  coreRestores: readonly CoreRestore[];
  /** The primary Worldbook whose entries a restore rewrites, read whole by preflight and final readback. */
  primaryWorldbook: string | null;
  /** Captured IDs outside the reset set, which the final read must still show. */
  preservedRegexIds: readonly string[];
  preservedScriptIds: readonly string[];
  summary: WorkshopTavernResetSummaryV1;
  factsDigest: string;
  planHash: string;
}>;

/**
 * A book reset deletes: one the host lets maintenance delete, that the
 * current card claims, or links while no other card claims it. Another
 * card's installation is never in the set.
 */
export function isResetWorldbook(record: ClassifiedInstallationRecord): boolean {
  return record.kind === 'book' && record.actions.includes('delete') && (
    record.owner.relation === 'current'
    || (record.owner.linkedByCurrentCard && record.owner.relation !== 'other')
  );
}

function scriptIndex(scripts: WorkshopTavernCharacterScriptCapture) {
  return indexScripts({ scriptIds: collectTavernHelperScriptIdsV1(scripts.rawTrees), scriptTrees: scripts.trees }, null);
}

/** Everything the reset is decided from, including the extension collections its writes compare. */
function resetFactsDigest(read: MaintenanceRead): Effect.Effect<string, unknown> {
  return Effect.flatMap(maintenanceFactsDigest(read, true), (facts) => sha256Hex(utf8Encoder.encode(JSON.stringify({
    facts,
    regexes: read.regexes?.rawRegexes ?? null,
    scripts: read.scripts?.rawTrees ?? null,
  }))));
}

function coreRestoreKey({ record }: CoreRestore): string {
  switch (record.kind) {
    case 'regex': return `regex\u0000${record.regex.id}`;
    case 'script': return `script\u0000${record.script.id}`;
    case 'worldbook': return `worldbook\u0000${record.worldbookName}\u0000${record.entry.uid}`;
  }
}

/**
 * Each Card Manifest-owned record whose published original is available and
 * differs from what the card stores now. A record that is missing, renamed
 * or ambiguous has no restore; one that a Ledger records is Workshop's, not
 * the card's.
 */
const coreRestores = Effect.fn('tavern.maintenance.reset-core-restores')(function* (
  card: WorkshopTavernPinnedCard,
  capture: CoreCapture,
  rewritesWorldbookEntries: boolean,
): Effect.fn.Return<readonly CoreRestore[], unknown> {
  const restores: CoreRestore[] = [];
  for (const definition of card.entries) {
    const published = card.originals?.get(definition.entryId);
    if (published === undefined) continue;
    const located = yield* thrownAsFailure(tavernRuntimeEntryKind(definition.kind).coreOriginal({
      definition,
      capture,
      target: { packageId: cardEntryOwner(card, definition.entryId), entryId: definition.entryId },
      published,
    })).pipe(
      // A record the card no longer holds uniquely has nothing to restore in
      // place; reset leaves it as it is and still removes Workshop artifacts.
      Effect.catchIf(
        (error) => error instanceof WorkshopTavernTargetMaterializationError,
        () => Effect.succeed(null),
      ),
    );
    if (located === null) continue;
    const written = writtenCoreRecord(located.record, published);
    if (canonicalJsonEquals(controlledCoreRecord(written), controlledCoreRecord(located.record))) continue;
    if (written.kind === 'worldbook' && !rewritesWorldbookEntries) continue;
    restores.push({ record: located.record, written });
  }
  return restores;
});

/**
 * Decides a reset from one fresh read. It needs no Ledger to be readable:
 * books come from the current card's links and claims, Regexes also from the
 * Workshop marker namespace, Scripts only from readable Ledgers. Whatever a
 * retained Ledger records stays. `touched` is what the read read whole; a
 * book to delete outside it means the inspection is stale.
 */
export const planMaintenanceReset = Effect.fn('tavern.maintenance.plan-reset')(function* (
  read: MaintenanceRead,
  touched: ReadonlySet<string>,
  card: WorkshopTavernPinnedCard | null,
  rewritesWorldbookEntries: boolean,
): Effect.fn.Return<MaintenanceResetPlan, unknown> {
  const { scan } = read.view.observation;
  const { regexes, scripts } = read;
  if (regexes === undefined || scripts === undefined) throw new TypeError('Reset read did not capture character extensions');
  const removedRecords = read.view.records.filter(isResetWorldbook);
  const deletes = removedRecords.map(({ worldbookName }) => worldbookName);
  if (deletes.some((name) => !touched.has(name))) {
    return yield* Effect.fail(new WorkshopTavernMaintenanceRejection('stale', {
      stage: 'installation-maintenance',
      field: 'inspection',
      reason: 'inspection-expired',
    }, 'Workshop installations changed after inspection'));
  }
  const deleted = new Set(deletes);
  const references = ledgerExtensionReferences(read.view.records, deleted);
  const coreRegexIds = new Set(card?.entries.flatMap(({ kind, sourceBinding }) => (
    kind === 'regex' ? [String(sourceBinding.sourceId)] : []
  )));
  const regexRemovals = regexes.regexes.filter(({ id, scriptName }) => (
    regexes.byId.get(id) != null
    && !references.retained.regexIds.has(id)
    && !coreRegexIds.has(id)
    && (references.exclusive.regexIds.has(id) || hasWorkshopManagedEntryNamespace(scriptName))
  ));
  const scriptsById = scripts === null ? null : scriptIndex(scripts).byId;
  const scriptRemovals = [...references.exclusive.scriptIds].filter((id) => scriptsById?.get(id) != null);

  const primaryWorldbook = scan.bindings.primary;
  const primary = primaryWorldbook === null ? undefined : read.books.get(primaryWorldbook);
  let primaryEntries: ReturnType<typeof indexPrimaryEntries> | undefined;
  const restores = card === null ? [] : yield* coreRestores(card, {
    regexes: regexes.byId,
    primary: primary === undefined ? null : primaryWorldbook,
    primaryEntry: (name, uid) => (primary?.name === name
      ? (primaryEntries ??= indexPrimaryEntries(primary)).get(uid)
      : undefined),
    scripts: scriptsById ?? new Map(),
    managedScripts: new Set([...references.exclusive.scriptIds, ...references.retained.scriptIds]),
  }, rewritesWorldbookEntries);

  const removedRegexIds = new Set(regexRemovals.map(({ id }) => id));
  const removedScriptIds = new Set(scriptRemovals);
  const restoresWorldbook = restores.some(({ record }) => record.kind === 'worldbook');
  const targetBindings: WorkshopTavernCharacterBindings = {
    primary: scan.bindings.primary,
    additional: scan.bindings.additional.filter((name) => !deleted.has(name)),
  };
  const factsDigest = yield* resetFactsDigest(read);
  const planHash = yield* domainHash(RESET_PLAN_HASH_DOMAIN, {
    characterId: scan.characterId,
    bindings: scan.bindings,
    targetBindings,
    deletes,
    regexRemovals: [...removedRegexIds],
    scriptRemovals,
    coreRestores: restores.map(coreRestoreKey),
    factsDigest,
  });
  const count = (kind: CoreReplacementRecord['kind']) => restores.filter(({ record }) => record.kind === kind).length;
  return Object.freeze({
    characterId: scan.characterId,
    bindings: scan.bindings,
    targetBindings,
    deletes: Object.freeze(deletes),
    regexRemovals: Object.freeze(regexRemovals),
    scriptRemovals: Object.freeze(scriptRemovals),
    coreRestores: Object.freeze(restores),
    primaryWorldbook: restoresWorldbook ? primaryWorldbook : null,
    preservedRegexIds: Object.freeze(regexes.regexes.flatMap(({ id }) => (removedRegexIds.has(id) ? [] : [id]))),
    preservedScriptIds: Object.freeze([...scriptsById?.keys() ?? []].filter((id) => !removedScriptIds.has(id))),
    summary: {
      worldbooks: deletes.length,
      coreWorldbookEntries: count('worldbook'),
      coreRegexes: count('regex'),
      coreScripts: count('script'),
      regexes: regexRemovals.length,
      scripts: scriptRemovals.length,
      replacements: removedRecords.reduce((total, { ledger }) => total + (ledger?.replacements.length ?? 0), 0),
      coreRestore: card !== null,
    },
    factsDigest,
    planHash,
  });
}, thrownAsFailure);

/** Whether a fresh read still holds every fact the reset was decided from. */
export function resetPreflightMatches(plan: MaintenanceResetPlan, preflight: MaintenanceRead): Effect.Effect<boolean, unknown> {
  return Effect.map(resetFactsDigest(preflight), (digest) => digest === plan.factsDigest);
}

/**
 * Persists a prepared reset from its admitted preflight. `write` fences and
 * records every host call; `stage` names the step a failure belongs to.
 * Core restores keep each record's live switch.
 */
export const persistMaintenanceReset = Effect.fn('tavern.maintenance.persist-reset')(function* (input: Readonly<{
  adapter: WorkshopTavernAdapter;
  plan: MaintenanceResetPlan;
  preflight: MaintenanceRead;
  write: ReturnType<typeof createApplyWriter>['write'];
  stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void;
}>): Effect.fn.Return<void, unknown> {
  const { adapter, plan, preflight, write, stage } = input;
  const expectedBook = (name: string): WorkshopTavernWorldbookProjection => {
    const book = preflight.books.get(name);
    if (book === undefined) throw new TypeError('Reset preflight did not read a touched Worldbook');
    return book;
  };
  const worldbookChanges: WorkshopTavernWorldbookEnabledChange[] = [];
  const regexUpdates: WorkshopTavernCharacterRegexMutation['updates'][number][] = [];
  const scriptUpdates: WorkshopTavernCharacterScriptMutation['updates'][number][] = [];
  for (const { record, written } of plan.coreRestores) {
    if (record.kind === 'worldbook' && written.kind === 'worldbook') {
      const { enabled } = record.entry;
      worldbookChanges.push({ uid: record.entry.uid, expectedEnabled: enabled, enabled, entry: { ...written.entry, enabled } });
    } else if (record.kind === 'regex' && written.kind === 'regex') {
      regexUpdates.push({
        kind: 'content',
        expected: record.regex,
        regex: { ...written.regex, enabled: record.regex.enabled },
        preserveUnknownFields: true,
      });
    } else if (record.kind === 'script' && written.kind === 'script') {
      scriptUpdates.push({ kind: 'content', existing: true, script: { ...written.script, enabled: record.script.enabled } });
    }
  }
  if (worldbookChanges.length > 0) {
    const name = plan.primaryWorldbook!;
    stage({ stage: 'apply-write', field: 'worldbook' });
    yield* write('primary-worldbook', (assertCanSubmit) => adapter.setWorldbookEntriesEnabled(
      name, worldbookChanges, expectedBook(name), assertCanSubmit,
    ));
  }
  if (regexUpdates.length + plan.regexRemovals.length > 0) {
    stage({ stage: 'apply-write', field: 'regexes' });
    yield* write('character-regexes', (assertCanSubmit) => adapter.mutateCharacterRegexes({
      capture: preflight.regexes!,
      removals: plan.regexRemovals.map((expected) => ({ expected })),
      updates: regexUpdates,
      managedOrderIds: [],
    }, assertCanSubmit));
  }
  if (scriptUpdates.length + plan.scriptRemovals.length > 0) {
    const scripts = preflight.scripts!;
    stage({ stage: 'apply-write', field: 'character-scripts' });
    yield* write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: scripts.target,
      expectedRawTrees: scripts.rawTrees,
      removals: plan.scriptRemovals,
      updates: scriptUpdates,
    }, assertCanSubmit));
  }
  if (!sameBindings(plan.bindings, plan.targetBindings)) {
    stage({ stage: 'apply-write', field: 'worldbook-bindings' });
    yield* write('character-binding', (assertCanSubmit) => adapter.rebindCurrentCharacter(
      plan.characterId, plan.bindings, plan.targetBindings, assertCanSubmit,
    ));
  }
  for (const name of plan.deletes) {
    stage({ stage: 'apply-write', field: 'worldbook' });
    yield* write('worldbook-deletion', (assertCanSubmit) => adapter.deleteWorldbook(name, expectedBook(name), assertCanSubmit));
  }
}, thrownAsFailure);

function restoredCoreRecord(final: MaintenanceRead, record: CoreReplacementRecord): CoreReplacementRecord | null {
  switch (record.kind) {
    case 'regex': {
      const regex = final.regexes?.byId.get(record.regex.id)?.regex;
      return regex === undefined ? null : { kind: 'regex', regex };
    }
    case 'script': {
      const script = final.scripts && scriptIndex(final.scripts).byId.get(record.script.id);
      return script ? { kind: 'script', script } : null;
    }
    case 'worldbook': {
      const book = final.books.get(record.worldbookName);
      const entry = book && indexPrimaryEntries(book).get(record.entry.uid);
      return entry ? { kind: 'worldbook', worldbookName: record.worldbookName, entry } : null;
    }
  }
}

function enabledOf(record: CoreReplacementRecord): boolean {
  switch (record.kind) {
    case 'regex': return record.regex.enabled;
    case 'script': return record.script.enabled;
    case 'worldbook': return record.entry.enabled;
  }
}

/**
 * The final durable read must show the reset's whole boundary: deleted books
 * and removed extensions gone, the card's links as planned, every restored
 * record equal to its original with its switch kept, and every other
 * captured Regex and Script still present. A mismatch is reported, never
 * retried from another source.
 */
export function verifyMaintenanceReset(plan: MaintenanceResetPlan, final: MaintenanceRead): void {
  const { scan } = final.view.observation;
  if (scan.characterId !== plan.characterId) throw new WorkshopTavernMaintenanceVerificationError('character');
  const names = new Set(scan.workshopWorldbookNames);
  if (plan.deletes.some((name) => names.has(name))) throw new WorkshopTavernMaintenanceVerificationError('deleted');
  if (!sameBindings(scan.bindings, plan.targetBindings)) throw new WorkshopTavernMaintenanceVerificationError('bindings');
  const regexIds = new Set(final.regexes?.byId.keys());
  const scriptIds = new Set(final.scripts ? collectTavernHelperScriptIdsV1(final.scripts.rawTrees) : []);
  if (
    plan.regexRemovals.some(({ id }) => regexIds.has(id))
    || plan.scriptRemovals.some((id) => scriptIds.has(id))
  ) {
    throw new WorkshopTavernMaintenanceVerificationError('extensions');
  }
  if (
    plan.preservedRegexIds.some((id) => !regexIds.has(id))
    || plan.preservedScriptIds.some((id) => !scriptIds.has(id))
  ) {
    throw new WorkshopTavernMaintenanceVerificationError('preserved');
  }
  for (const { record, written } of plan.coreRestores) {
    const restored = restoredCoreRecord(final, record);
    if (restored === null || enabledOf(restored) !== enabledOf(record) || !canonicalJsonEquals(controlledCoreRecord(restored), controlledCoreRecord(written))) {
      throw new WorkshopTavernMaintenanceVerificationError('core');
    }
  }
}
