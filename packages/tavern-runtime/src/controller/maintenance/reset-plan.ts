import {
  WORKSHOP_TAVERN_RESET_CORE_GAPS,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernResetGap,
  type WorkshopTavernResetSummary,
} from '@daoyuan/domain/tavern';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { parseWorkshopManagedEntryMarkerV1, workshopTavernOwnerConcernsCurrentCard } from '@daoyuan/domain/tavern';
import {
  collectTavernHelperScriptIdsV1,
  omitTavernHelperScriptRuntimeStateV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import { indexWorldbookEntries } from '@daoyuan/domain/tavern/worldbook';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernWorldbookEnabledChange, WorkshopTavernWorldbookProjection } from '../../adapters';
import type { WorkshopTavernHostWorldbookEntry } from '../../domain';
import { isHostRecord as isRecord } from '../../host-operations/values';
import { thrownAsFailure } from '../../shared/host-effect';
import { locateBuiltinRecord, type WorkshopTavernPinnedCard } from '../bundle-bindings';
import { indexScripts } from '../inventory';
import { publishedOriginal, writtenCoreRecord } from '../kinds';
import { domainHash, sha256Hex } from '../support';
import {
  admitScriptWrite, cleanupReferences, detachedFingerprints, extensionRemovals, maintenanceFactsDigest,
  type MaintenanceRead, type MaintenanceRepairPlan,
} from './repair-plan';

const RESET_PLAN_HASH_DOMAIN = 'daoyuan.workshop.tavern.current-character-reset.v1';
const utf8Encoder = new TextEncoder();

/** The primary book's built-in entries rewritten in place, and the whole book as it must read afterwards. */
type CoreWorldbookRestore = Readonly<{
  name: string;
  changes: readonly WorkshopTavernWorldbookEnabledChange[];
  entries: readonly WorkshopTavernHostWorldbookEntry[];
}>;

export type ResetRead = Readonly<MaintenanceRead & {
  primary?: WorkshopTavernWorldbookProjection;
  /** What the reset could not read and goes on without. */
  gaps?: readonly WorkshopTavernResetGap[];
}>;

/** The registered card a reset restores built-in entries from, or why there is none. */
export type ResetCard = WorkshopTavernPinnedCard | Extract<WorkshopTavernResetGap, `card-${string}`>;

export type ResetRepairPlan = Pick<MaintenanceRepairPlan,
  'characterId' | 'bindings' | 'targetBindings' | 'detaches' | 'detachedFingerprints' | 'deletes' | 'regexRemovals' | 'scriptRemovals' | 'factsDigest' | 'planHash'
> & Readonly<{
  /** This card's books that stay because another card links them, or may. */
  kept: readonly string[];
  coreWorldbooks: readonly CoreWorldbookRestore[];
  coreRegexUpdates: readonly Readonly<{
    expected: WorkshopTavernObservedRegexV1;
    regex: WorkshopTavernObservedRegexV1;
  }>[];
  coreScriptUpdates: readonly Readonly<{ expected: WorkshopTavernObservedScriptV1; script: WorkshopTavernObservedScriptV1 }>[];
  expectedRegexes: readonly WorkshopTavernObservedRegexV1[];
  expectedScripts: readonly unknown[];
  manifestIdentity: string | null;
  summary: WorkshopTavernResetSummary;
}>;

function hasUnreadableRetainedLedger(read: ResetRead, deleted: ReadonlySet<string>): boolean {
  return read.view.records.some((record) => !deleted.has(record.worldbookName) && record.ledger === null);
}

/**
 * Running scripts rewrite their own data, info and buttons, so those changes
 * alone never make a prepared reset stale. A script this reset rewrites keeps
 * its whole body in the comparison: that write replaces its data.
 */
function resetFactsDigest(
  read: ResetRead,
  deletedNames: readonly string[],
  manifestIdentity: string | null,
  rewrittenScriptIds: ReadonlySet<string>,
): Effect.Effect<string, unknown> {
  return Effect.gen(function* () {
    const factsDigest = yield* maintenanceFactsDigest(read, true);
    return yield* sha256Hex(utf8Encoder.encode(JSON.stringify({
      factsDigest,
      regexes: read.regexes?.rawRegexes ?? null,
      scripts: read.scripts?.rawTrees.map((item) => (
        isRecord(item) && typeof item.id === 'string' && rewrittenScriptIds.has(item.id)
          ? item : omitTavernHelperScriptRuntimeStateV1(item)
      )) ?? null,
      primary: read.primary?.rawFingerprint ?? null,
      deletedNames,
      manifest: manifestIdentity,
    })));
  });
}

/**
 * The books this card owns or links. One no other card links is deleted. One
 * another card links, or may link while links are unknown, is kept, but it
 * leaves this card just the same: its links, its extensions here and its claim
 * on this card go.
 */
function resetWorldbooks(read: ResetRead): Readonly<{ deletes: readonly string[]; kept: readonly string[] }> {
  const deletes: string[] = [];
  const kept: string[] = [];
  const records = new Map(
    read.view.records
      .filter((record) => record.kind === 'book')
      .map((record) => [record.worldbookName, record] as const),
  );
  for (const name of read.view.observation.scan.workshopWorldbookNames) {
    const record = records.get(name);
    if (record === undefined || !read.books.has(name) || !workshopTavernOwnerConcernsCurrentCard(record.owner)) continue;
    (record.exclusiveToCurrentCard ? deletes : kept).push(name);
  }
  return { deletes, kept };
}

/**
 * The kept books whose claim on this card can be removed. The host removes every
 * Binding of a book at once, so a book another card also claims stays as it is;
 * the final inspection then reports the reset as incomplete.
 */
function releasableClaims(read: ResetRead, kept: readonly string[]): readonly string[] {
  const { scan, readControls, canDetachBindings } = read.view.observation;
  if (!canDetachBindings) return [];
  const names = new Set(kept);
  return scan.books.flatMap((book) => {
    if (book.status !== 'read' || !names.has(book.name)) return [];
    const { claimsCharacter, bindings } = readControls(book);
    return claimsCharacter && bindings.every(({ data }) => data.characterId === scan.characterId) ? [book.name] : [];
  });
}

/** Builds the destructive current-card recovery plan without parsing Ledgers. */
export const planCurrentCharacterReset = Effect.fn('tavern.maintenance.plan-reset')(function* (
  read: ResetRead,
  source: ResetCard,
  /** An older owner bridge cannot rewrite a primary entry in place, so its restore is unavailable. */
  rewritesWorldbookEntries: boolean,
): Effect.fn.Return<ResetRepairPlan, unknown> {
  const card = typeof source === 'string' ? null : source;
  const { deletes: deletedNames, kept } = resetWorldbooks(read);
  const detaches = releasableClaims(read, kept);
  // What stops belonging to this card, whether or not the book itself is deleted.
  const released = new Set([...deletedNames, ...kept]);
  const linksToRemove = new Set(read.view.observation.scan.bindings.additional.filter((name) => (
    read.view.records.some((record) => record.worldbookName === name
      && workshopTavernOwnerConcernsCurrentCard(record.owner))
  )));
  const targetBindings = {
    primary: released.has(read.view.observation.scan.bindings.primary ?? '')
      ? null
      : read.view.observation.scan.bindings.primary,
    additional: read.view.observation.scan.bindings.additional.filter((name) => !linksToRemove.has(name)),
  } satisfies ResetRepairPlan['targetBindings'];

  const cleanup = cleanupReferences(read, released);
  const retainedLedgerUnknown = hasUnreadableRetainedLedger(read, released);
  const regexIds = new Set(cleanup.regexIds);
  // A marked Regex no readable record names may belong to a kept book whose record is unreadable.
  let ownerUnknown = false;
  for (const regex of read.regexes?.regexes ?? []) {
    if (
      regexIds.has(regex.id)
      || parseWorkshopManagedEntryMarkerV1(regex.scriptName) === null
      || cleanup.retained.regexIds.has(regex.id)
    ) continue;
    if (retainedLedgerUnknown) ownerUnknown = true;
    else regexIds.add(regex.id);
  }
  const { regexRemovals, scriptRemovals } = extensionRemovals(read, { regexIds, scriptIds: cleanup.scriptIds });

  const { primary } = read;
  const restoresPrimary = primary !== undefined && rewritesWorldbookEntries && !released.has(primary.name);
  const primaryEntries = primary && indexWorldbookEntries(primary);
  const scripts = read.scripts && indexScripts({
    scriptIds: collectTavernHelperScriptIdsV1(read.scripts.rawTrees), scriptTrees: read.scripts.trees,
  }, null);
  const restoredEntries = new Map<number, WorkshopTavernHostWorldbookEntry>();
  const coreRegexUpdates: { expected: WorkshopTavernObservedRegexV1; regex: WorkshopTavernObservedRegexV1 }[] = [];
  const coreScriptUpdates: { expected: WorkshopTavernObservedScriptV1; script: WorkshopTavernObservedScriptV1 }[] = [];
  for (const definition of card?.entries ?? []) {
    const content = publishedOriginal(card?.originals, definition.entryId);
    const record = content === undefined ? null : locateBuiltinRecord(definition, {
      primaryWorldbookName: primary?.name ?? null,
      primaryEntry: (uid) => primaryEntries?.get(uid),
      regex: (id) => read.regexes?.byId.get(id)?.regex,
      script: (id) => scripts?.byId.get(id),
      managesScript: (id) => cleanup.scriptIds.has(id) || cleanup.retained.scriptIds.has(id),
    });
    if (record === null || content === undefined) continue;
    const written = writtenCoreRecord(record, content);
    if (canonicalJsonEquals(written, record)) continue;
    if (written.kind === 'worldbook') {
      if (restoresPrimary) restoredEntries.set(written.entry.uid, written.entry);
    } else if (written.kind === 'regex' && record.kind === 'regex') {
      if (!regexIds.has(record.regex.id)) coreRegexUpdates.push({ expected: record.regex, regex: written.regex });
    } else if (written.kind === 'script' && record.kind === 'script') {
      coreScriptUpdates.push({ expected: record.script, script: written.script });
    }
  }
  const coreWorldbooks: readonly CoreWorldbookRestore[] = primary === undefined || restoredEntries.size === 0 ? [] : [{
    name: primary.name,
    changes: primary.entries.flatMap(({ uid, enabled }) => {
      const entry = restoredEntries.get(uid);
      return entry === undefined ? [] : [{ uid, expectedEnabled: enabled, enabled: entry.enabled, entry }];
    }),
    entries: primary.entries.map((entry) => restoredEntries.get(entry.uid) ?? entry),
  }];
  yield* admitScriptWrite(read, scriptRemovals.length > 0 || coreScriptUpdates.length > 0);

  const extendedFacts = yield* resetFactsDigest(
    read, deletedNames, card?.coreVersion ?? null, new Set(coreScriptUpdates.map(({ expected }) => expected.id)),
  );
  const planHash = yield* domainHash(RESET_PLAN_HASH_DOMAIN, {
    characterId: read.view.observation.scan.characterId,
    targetBindings,
    detaches,
    deletes: deletedNames,
    regexRemovals: regexRemovals.map(({ expected }) => expected.id),
    scriptRemovals,
    coreWorldbooks: coreWorldbooks.map(({ name, changes }) => [name, changes.map(({ uid }) => uid)]),
    coreRegexUpdates: coreRegexUpdates.map(({ expected }) => expected.id),
    coreScriptUpdates: coreScriptUpdates.map(({ expected }) => expected.id),
    factsDigest: extendedFacts,
  });
  const gaps: WorkshopTavernResetGap[] = [
    ...(typeof source === 'string' ? [source] : []),
    ...(card?.entries.length && card.originals?.status !== 'loaded' ? ['originals-unavailable' as const] : []),
    ...(card?.entries.some((entry) => entry.sourceBinding.sourceType === 'worldbook') && !restoresPrimary
      ? ['primary-worldbook-unavailable' as const] : []),
    ...read.gaps ?? [],
    ...(ownerUnknown ? ['regex-owner-unknown' as const] : []),
  ];
  const summary = {
    worldbooks: deletedNames.length,
    worldbookNames: deletedNames,
    coreWorldbookEntries: coreWorldbooks.reduce((total, item) => total + item.changes.length, 0),
    coreRegexes: coreRegexUpdates.length,
    coreScripts: coreScriptUpdates.length,
    exclusiveRegexes: regexRemovals.length,
    exclusiveScripts: scriptRemovals.length,
    coreRestoreAvailable: !gaps.some((gap) => (WORKSHOP_TAVERN_RESET_CORE_GAPS as readonly WorkshopTavernResetGap[]).includes(gap)),
    ...(gaps.length === 0 ? {} : { gaps }),
  } satisfies WorkshopTavernResetSummary;
  return Object.freeze({
    characterId: read.view.observation.scan.characterId,
    bindings: read.view.observation.scan.bindings,
    targetBindings,
    detaches: Object.freeze(detaches),
    detachedFingerprints: detachedFingerprints(read, detaches),
    deletes: Object.freeze(deletedNames),
    kept: Object.freeze(kept),
    regexRemovals,
    scriptRemovals,
    coreWorldbooks: Object.freeze(coreWorldbooks),
    coreRegexUpdates: Object.freeze(coreRegexUpdates),
    coreScriptUpdates: Object.freeze(coreScriptUpdates),
    expectedRegexes: Object.freeze(read.regexes?.regexes ?? []),
    expectedScripts: Object.freeze(read.scripts?.rawTrees ?? []),
    manifestIdentity: card?.coreVersion ?? null,
    summary,
    factsDigest: extendedFacts,
    planHash,
  });
}, thrownAsFailure);

export function resetFactsMatch(plan: ResetRepairPlan, read: ResetRead): Effect.Effect<boolean, unknown> {
  return Effect.map(
    resetFactsDigest(
      read, plan.deletes, plan.manifestIdentity, new Set(plan.coreScriptUpdates.map(({ expected }) => expected.id)),
    ),
    digest => digest === plan.factsDigest,
  );
}
