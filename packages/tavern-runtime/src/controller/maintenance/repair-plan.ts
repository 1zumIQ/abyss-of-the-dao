import { isHostRecord as isRecord } from '../../host-operations/values';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopTavernMaintenanceSummaryV1, WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';

import type {
  WorkshopTavernCharacterBindings,
  WorkshopTavernInstallationScanBook,
  WorkshopTavernWorldbookProjection,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterScriptCapture,
} from '../../adapters';
import { withoutBindingEntries } from '../../domain';
import { thrownAsFailure } from '../../shared/host-effect';
import { domainHash, sha256Hex } from '../support';

import { inspectCurrentCardOwnership, type ClassifiedInstallationRecord, type InstallationMaintenanceView } from './classify';
import { WorkshopTavernMaintenanceRejection, type ResolvedMaintenanceRepair } from './handles';

const MAINTENANCE_PLAN_HASH_DOMAIN = 'daoyuan.workshop.tavern.installation-maintenance.v1';
const utf8Encoder = new TextEncoder();

/** One durable maintenance read: the classified view and the whole books a plan rewrites or deletes. */
export type MaintenanceRead = Readonly<{
  view: InstallationMaintenanceView;
  books: ReadonlyMap<string, WorkshopTavernWorldbookProjection>;
  regexes?: WorkshopTavernCharacterRegexCapture;
  scripts?: WorkshopTavernCharacterScriptCapture | null;
}>;

/**
 * A prepared repair of the current card. Writes run in a fixed order:
 * detach (each book rewritten without its Binding, from its captured
 * content), then one rebind of the card's links, then each deletion.
 * Detaching first means a stopped plan never leaves a second claimant
 * linked; deleting last means no deleted book is still linked by the card.
 */
export type MaintenanceRepairPlan = Readonly<{
  characterId: string;
  bindings: WorkshopTavernCharacterBindings;
  targetBindings: WorkshopTavernCharacterBindings;
  detaches: readonly string[];
  /** Each detached book's expected raw fingerprint: the prepared book without its Binding. */
  detachedFingerprints: ReadonlyMap<string, string>;
  deletes: readonly string[];
  /** Regexes and Scripts only the deleted books' Ledgers record, as captured. */
  regexRemovals: readonly WorkshopTavernObservedRegexV1[];
  scriptRemovals: readonly string[];
  /** Whether the final state must meet the current card's ownership postcondition. */
  touchesCurrentCard: boolean;
  summary: WorkshopTavernMaintenanceSummaryV1;
  /** Fingerprint of every fact the plan was decided from; apply preflight must match it. */
  factsDigest: string;
  planHash: string;
}>;

/** The books a repair set rewrites or deletes, read whole for their expected content. */
export function maintenanceTouchedWorldbooks(
  repairs: readonly ResolvedMaintenanceRepair[],
): readonly string[] {
  return repairs.flatMap(({ op, record }) => (
    op === 'detach' || op === 'delete' ? [record.worldbookName] : []
  ));
}

/**
 * Everything the decision depends on: the card, its links, every Workshop
 * name and control entry, the whole touched books and, for deletions, every
 * card's links. Host values are not always canonical JSON, so this hashes
 * their deterministic serialization; differing key order only reads as stale.
 */
export function maintenanceFactsDigest(
  read: MaintenanceRead,
  includeLinks: boolean,
): Effect.Effect<string, unknown> {
  const { scan, links } = read.view.observation;
  return sha256Hex(utf8Encoder.encode(JSON.stringify({
    characterId: scan.characterId,
    bindings: scan.bindings,
    workshopWorldbookNames: scan.workshopWorldbookNames,
    books: scan.books,
    omittedBookCount: scan.omittedBookCount,
    links: includeLinks ? links : null,
    touched: [...read.books].map(([name, book]) => [name, book.rawFingerprint]),
  })));
}

/** The canonical raw a detach must persist: everything the book stored but its Binding. */
function detachedFingerprint(read: MaintenanceRead, name: string): string {
  const book = read.books.get(name);
  if (book?.rawFingerprint === undefined) throw new TypeError('Maintenance read did not read a detached Worldbook');
  const raw: unknown = JSON.parse(book.rawFingerprint);
  if (!isRecord(raw) || !isRecord(raw.entries)) {
    throw new TypeError('Detached Worldbook raw content is invalid');
  }
  return canonicalizeJson(withoutBindingEntries({ ...raw, entries: raw.entries }));
}

function withoutBinding(book: WorkshopTavernInstallationScanBook): WorkshopTavernInstallationScanBook {
  return book.status === 'read'
    ? { ...book, controls: book.controls.filter(({ kind }) => kind !== 'binding') }
    : book;
}

type LedgerExtensionIds = Readonly<{ regexIds: Set<string>; scriptIds: Set<string> }>;

/**
 * The one ownership index of Ledger-recorded extensions, built once over
 * every inspected Ledger. `exclusive` holds the Regex and Script IDs only the
 * `removed` books' Ledgers record, the most their removal may take with it;
 * `retained` holds every ID another book's Ledger still records.
 */
export function ledgerExtensionReferences(
  records: readonly ClassifiedInstallationRecord[],
  removed: ReadonlySet<string>,
): Readonly<{ exclusive: LedgerExtensionIds; retained: LedgerExtensionIds }> {
  const exclusive = { regexIds: new Set<string>(), scriptIds: new Set<string>() };
  const retained = { regexIds: new Set<string>(), scriptIds: new Set<string>() };
  for (const record of records) {
    const into = removed.has(record.worldbookName) ? exclusive : retained;
    for (const pkg of record.ledger?.packages ?? []) {
      for (const entry of pkg.entries) {
        if (entry.kind === 'regex') into.regexIds.add(entry.regexId);
        else if (entry.kind === 'script') into.scriptIds.add(entry.scriptId);
      }
    }
  }
  for (const id of retained.regexIds) exclusive.regexIds.delete(id);
  for (const id of retained.scriptIds) exclusive.scriptIds.delete(id);
  return { exclusive, retained };
}

/**
 * Decides a plan from a fresh read. Each repair must still be offered on the
 * same record now, or the inspection is stale. A plan that changes the
 * current card must leave it with at most one bound installation, no unbound
 * claimant and no missing or unreadable Workshop link.
 */
export const planMaintenanceRepairs = Effect.fn('tavern.maintenance.plan')(function* (
  read: MaintenanceRead,
  repairs: readonly ResolvedMaintenanceRepair[],
): Effect.fn.Return<MaintenanceRepairPlan, unknown> {
  const { scan } = read.view.observation;
  const fresh = new Map(read.view.records.map((record) => [`${record.kind}\u0000${record.worldbookName}`, record]));
  const names = { bind: [] as string[], unbind: [] as string[], detach: [] as string[], delete: [] as string[] };
  for (const { op, record } of repairs) {
    const current = fresh.get(`${record.kind}\u0000${record.worldbookName}`);
    if (current === undefined || !current.actions.includes(op)) {
      return yield* Effect.fail(new WorkshopTavernMaintenanceRejection('stale', {
        stage: 'installation-maintenance',
        field: 'repair-target',
        reason: 'inspection-expired',
      }, 'Workshop installation changed after inspection'));
    }
    names[op].push(record.worldbookName);
  }
  const linked = new Set(scan.bindings.additional);
  const removed = new Set([...names.unbind, ...names.detach, ...names.delete]);
  const targetBindings: WorkshopTavernCharacterBindings = {
    primary: scan.bindings.primary,
    additional: [
      ...scan.bindings.additional.filter((name) => !removed.has(name)),
      ...names.bind.filter((name) => !linked.has(name)),
    ],
  };
  const touchesCurrentCard = names.bind.length + names.unbind.length + names.detach.length > 0
    || names.delete.some((name) => linked.has(name));
  const deleted = new Set(names.delete);
  const cleanup = ledgerExtensionReferences(read.view.records, deleted).exclusive;
  if (cleanup.regexIds.size > 0 && !read.regexes) {
    return yield* Effect.fail(new WorkshopTavernMaintenanceRejection('host-incompatible', {
      stage: 'installation-maintenance', field: 'regexes', reason: 'host-capability-unavailable',
    }, 'Workshop character Regexes could not be captured for cleanup'));
  }
  if (cleanup.scriptIds.size > 0 && !read.scripts) {
    return yield* Effect.fail(new WorkshopTavernMaintenanceRejection('host-incompatible', {
      stage: 'installation-maintenance', field: 'character-scripts', reason: 'host-capability-unavailable',
    }, 'Workshop character scripts could not be captured for cleanup'));
  }
  const regexRemovals = [...cleanup.regexIds].flatMap((id) => {
    const observed = read.regexes?.byId.get(id);
    return observed ? [observed.regex] : [];
  });
  const scriptRemovals = read.scripts?.trees.flatMap((tree) => tree.kind === 'script' && cleanup.scriptIds.has(tree.script.id) ? [tree.script.id] : []) ?? [];
  const detached = new Set(names.detach);
  if (touchesCurrentCard && !inspectCurrentCardOwnership({
    characterId: scan.characterId,
    bindings: targetBindings,
    workshopWorldbookNames: scan.workshopWorldbookNames.filter((name) => !deleted.has(name)),
    books: scan.books
      .filter(({ name }) => !deleted.has(name))
      .map((book) => (detached.has(book.name) ? withoutBinding(book) : book)),
  }, read.view.observation.readControls).healthy) {
    return yield* Effect.fail(new WorkshopTavernMaintenanceRejection('input-invalid', {
      stage: 'installation-maintenance',
      field: 'repair-selection',
      reason: 'repair-postcondition',
    }, 'Workshop installation repairs leave the current card unresolved'));
  }
  const factsDigest = yield* maintenanceFactsDigest(read, names.delete.length > 0);
  const planHash = yield* domainHash(MAINTENANCE_PLAN_HASH_DOMAIN, {
    characterId: scan.characterId,
    bindings: scan.bindings,
    targetBindings,
    detaches: names.detach,
    deletes: names.delete,
    regexRemovals: regexRemovals.map(({ id }) => id),
    scriptRemovals,
    factsDigest,
  });
  return Object.freeze({
    characterId: scan.characterId,
    bindings: scan.bindings,
    targetBindings,
    detaches: Object.freeze(names.detach),
    detachedFingerprints: new Map(names.detach.map((name) => [name, detachedFingerprint(read, name)])),
    deletes: Object.freeze(names.delete),
    regexRemovals: Object.freeze(regexRemovals),
    scriptRemovals: Object.freeze(scriptRemovals),
    touchesCurrentCard,
    summary: {
      bind: names.bind.length,
      unbind: names.unbind.length,
      detach: names.detach.length,
      delete: names.delete.length,
    },
    factsDigest,
    planHash,
  });
}, thrownAsFailure);
