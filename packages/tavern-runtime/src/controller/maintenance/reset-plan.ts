import type { WorkshopTavernResetSummaryV1, WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { parseWorkshopManagedEntryMarkerV1 } from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import * as Effect from 'effect/Effect';

import type {
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernWorldbookProjection,
} from '../../adapters';
import { WORKSHOP_TAVERN_WORLD_BOOK_PREFIX } from '../../domain';
import { thrownAsFailure } from '../../shared/host-effect';
import { domainHash, sha256Hex } from '../support';
import { writtenCoreRecord, type CoreReplacementRecord } from '../kinds';
import type { WorkshopTavernPinnedCard } from '../bundle-bindings';
import { cleanupReferences, maintenanceFactsDigest, type MaintenanceRead } from './repair-plan';

const RESET_PLAN_HASH_DOMAIN = 'daoyuan.workshop.tavern.current-character-reset.v1';
const utf8Encoder = new TextEncoder();

type CoreWorldbookRestore = Readonly<{
  name: string;
  expected: WorkshopTavernWorldbookProjection;
  entries: readonly import('../../domain').WorkshopTavernHostWorldbookEntry[];
  entryUids: readonly number[];
}>;

export type ResetRead = Readonly<MaintenanceRead & {
  primary?: WorkshopTavernWorldbookProjection;
  regexes?: WorkshopTavernCharacterRegexCapture;
  scripts?: WorkshopTavernCharacterScriptCapture | null;
}>;

export type ResetRepairPlan = Readonly<{
  characterId: string;
  bindings: WorkshopTavernCharacterBindings;
  targetBindings: WorkshopTavernCharacterBindings;
  deletes: readonly string[];
  regexRemovals: readonly Readonly<{ expected: WorkshopTavernObservedRegexV1 }>[];
  scriptRemovals: readonly string[];
  coreWorldbooks: readonly CoreWorldbookRestore[];
  coreRegexUpdates: readonly Readonly<{
    expected: WorkshopTavernObservedRegexV1;
    regex: WorkshopTavernObservedRegexV1;
  }>[];
  coreScriptUpdates: readonly Readonly<{ expected: WorkshopTavernObservedScriptV1; script: WorkshopTavernObservedScriptV1 }>[];
  expectedRegexes: readonly WorkshopTavernObservedRegexV1[];
  expectedScripts: readonly unknown[];
  manifestIdentity: string | null;
  summary: WorkshopTavernResetSummaryV1;
  factsDigest: string;
  planHash: string;
}>;

function currentWorldbookEntry(
  primary: WorkshopTavernWorldbookProjection | undefined,
  sourceId: number,
  sourceName: string,
): import('../../domain').WorkshopTavernHostWorldbookEntry | null {
  const entry = primary?.entries.find((candidate) => candidate.uid === sourceId);
  return entry && candidateTitle(entry.name) === sourceName ? entry : null;
}

function candidateTitle(name: string): string {
  const newline = name.indexOf('\n');
  return newline === -1 ? name : name.slice(0, newline);
}

function currentRegex(
  capture: WorkshopTavernCharacterRegexCapture | undefined,
  sourceId: string,
  sourceName: string,
): WorkshopTavernObservedRegexV1 | null {
  const value = capture?.byId.get(sourceId);
  return value && value.regex.scriptName === sourceName ? value.regex : null;
}

function currentScript(
  capture: WorkshopTavernCharacterScriptCapture | null | undefined,
  sourceId: string,
  sourceName: string,
): WorkshopTavernObservedScriptV1 | null {
  for (const tree of capture?.trees ?? []) {
    if (tree.kind === 'script' && tree.script.id === sourceId && tree.script.name === sourceName) return tree.script;
  }
  return null;
}

function hasUnreadableRetainedLedger(read: ResetRead, deleted: ReadonlySet<string>): boolean {
  return read.view.records.some((record) => !deleted.has(record.worldbookName) && record.ledger === null);
}

function resetFactsDigest(
  read: ResetRead,
  deletedNames: readonly string[],
  manifestIdentity: string | null,
): Effect.Effect<string, unknown> {
  return Effect.gen(function* () {
    const factsDigest = yield* maintenanceFactsDigest(read, true);
    return yield* sha256Hex(utf8Encoder.encode(JSON.stringify({
      factsDigest,
      regexes: read.regexes?.rawRegexes ?? null,
      scripts: read.scripts?.rawTrees ?? null,
      primary: read.primary?.rawFingerprint ?? null,
      deletedNames,
      manifest: manifestIdentity,
    })));
  });
}

function resetWorldbookNames(read: ResetRead): readonly string[] {
  // Discover the Workshop namespace first. Ownership and shared-link evidence
  // only decide which discovered books are inside this character's reset scope.
  const records = new Map(
    read.view.records
      .filter((record) => record.kind === 'book')
      .map((record) => [record.worldbookName, record] as const),
  );
  return read.view.observation.scan.workshopWorldbookNames.flatMap((name) => {
    if (!name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) return [];
    const record = records.get(name);
    const book = read.books.get(name);
    if (
      record === undefined
      || book === undefined
      || (!record.owner.linkedByCurrentCard && record.owner.relation !== 'current')
      || record.owner.linkingCardCount > 1
    ) return [];
    return [name];
  });
}

/** Builds the destructive current-card recovery plan without parsing Ledgers. */
export const planCurrentCharacterReset = Effect.fn('tavern.maintenance.plan-reset')(function* (
  read: ResetRead,
  card: WorkshopTavernPinnedCard | null,
): Effect.fn.Return<ResetRepairPlan, unknown> {
  const deletedNames = resetWorldbookNames(read);
  const deleted = new Set(deletedNames);
  const linksToRemove = new Set(read.view.observation.scan.bindings.additional.filter((name) => (
    read.view.records.some((record) => record.worldbookName === name
      && (record.owner.linkedByCurrentCard || record.owner.relation === 'current'))
  )));
  const targetBindings = {
    primary: deleted.has(read.view.observation.scan.bindings.primary ?? '')
      ? null
      : read.view.observation.scan.bindings.primary,
    additional: read.view.observation.scan.bindings.additional.filter((name) => !linksToRemove.has(name)),
  } satisfies WorkshopTavernCharacterBindings;

  const cleanup = cleanupReferences(read, deleted);
  const retained = cleanup.retainedIds;
  const retainedLedgerUnknown = hasUnreadableRetainedLedger(read, deleted);
  const regexIds = new Set([...cleanup.regexIds]);
  for (const regex of read.regexes?.regexes ?? []) {
    if (
      !retainedLedgerUnknown
      && parseWorkshopManagedEntryMarkerV1(regex.scriptName) !== null
      && !retained.has(`regex:${regex.id}`)
    ) regexIds.add(regex.id);
  }
  const regexRemovals = [...regexIds].flatMap((id) => {
    const observed = read.regexes?.byId.get(id);
    return observed ? [{ expected: observed.regex }] : [];
  });
  const scriptRemovals = read.scripts?.trees.flatMap((tree) => (
    tree.kind === 'script' && cleanup.scriptIds.has(tree.script.id) ? [tree.script.id] : []
  )) ?? [];

  const coreWorldbooks: CoreWorldbookRestore[] = [];
  const coreRegexUpdates: { expected: WorkshopTavernObservedRegexV1; regex: WorkshopTavernObservedRegexV1 }[] = [];
  const coreScriptUpdates: { expected: WorkshopTavernObservedScriptV1; script: WorkshopTavernObservedScriptV1 }[] = [];
  if (card !== null) {
    for (const definition of card.entries) {
      if (definition.sourceBinding.sourceType === 'worldbook' && (definition.kind === 'worldbook' || definition.kind === 'character')) {
        const current = currentWorldbookEntry(read.primary, definition.sourceBinding.sourceId, definition.sourceBinding.sourceName);
        const content = card.originals?.get(definition.entryId);
        if (current && content !== undefined && read.primary) {
          const record: CoreReplacementRecord = { kind: 'worldbook', worldbookName: read.primary.name, entry: current };
          const written = (writtenCoreRecord(record, content) as Extract<CoreReplacementRecord, { kind: 'worldbook' }>).entry;
          const existing = coreWorldbooks.find((item) => item.name === read.primary!.name);
          const entries = (existing?.entries ?? read.primary.entries)
            .map((entry) => entry.uid === current.uid ? written : entry);
          if (existing) {
            coreWorldbooks.splice(coreWorldbooks.indexOf(existing), 1, { ...existing, entries, entryUids: [...existing.entryUids, current.uid] });
          } else {
            coreWorldbooks.push({ name: read.primary.name, expected: read.primary, entries, entryUids: [current.uid] });
          }
        }
      } else if (definition.sourceBinding.sourceType === 'regex' && definition.kind === 'regex') {
        const current = currentRegex(read.regexes, definition.sourceBinding.sourceId, definition.sourceBinding.sourceName);
        const content = card.originals?.get(definition.entryId);
        if (current && content !== undefined) {
          const record: CoreReplacementRecord = { kind: 'regex', regex: current };
          const written = (writtenCoreRecord(record, content) as Extract<CoreReplacementRecord, { kind: 'regex' }>).regex;
          if (!regexIds.has(current.id)) coreRegexUpdates.push({ expected: current, regex: written });
        }
      } else if (definition.sourceBinding.sourceType === 'script' && definition.kind === 'script') {
        const current = currentScript(read.scripts, definition.sourceBinding.sourceId, definition.sourceBinding.sourceName);
        const content = card.originals?.get(definition.entryId);
        if (current && content !== undefined) {
          const record: CoreReplacementRecord = { kind: 'script', script: current };
          const written = (writtenCoreRecord(record, content) as Extract<CoreReplacementRecord, { kind: 'script' }>).script;
          if (!cleanup.scriptIds.has(current.id)) coreScriptUpdates.push({ expected: current, script: written });
        }
      }
    }
  }

  const extendedFacts = yield* resetFactsDigest(read, deletedNames, card?.coreVersion ?? null);
  const planHash = yield* domainHash(RESET_PLAN_HASH_DOMAIN, {
    characterId: read.view.observation.scan.characterId,
    targetBindings,
    deletes: deletedNames,
    regexRemovals: regexRemovals.map(({ expected }) => expected.id),
    scriptRemovals,
    coreWorldbooks: coreWorldbooks.map(({ name, entryUids }) => [name, entryUids]),
    coreRegexUpdates: coreRegexUpdates.map(({ expected }) => expected.id),
    coreScriptUpdates: coreScriptUpdates.map(({ expected }) => expected.id),
    factsDigest: extendedFacts,
  });
  const summary = {
    worldbooks: deletedNames.length,
    worldbookNames: deletedNames,
    coreWorldbookEntries: coreWorldbooks.reduce((total, item) => total + item.entryUids.length, 0),
    coreRegexes: coreRegexUpdates.length,
    coreScripts: coreScriptUpdates.length,
    exclusiveRegexes: regexRemovals.length,
    exclusiveScripts: scriptRemovals.length,
    coreRestoreAvailable: card !== null,
  } satisfies WorkshopTavernResetSummaryV1;
  return Object.freeze({
    characterId: read.view.observation.scan.characterId,
    bindings: read.view.observation.scan.bindings,
    targetBindings,
    deletes: Object.freeze(deletedNames),
    regexRemovals: Object.freeze(regexRemovals),
    scriptRemovals: Object.freeze(scriptRemovals),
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
    resetFactsDigest(read, plan.deletes, plan.manifestIdentity),
    digest => digest === plan.factsDigest,
  );
}
