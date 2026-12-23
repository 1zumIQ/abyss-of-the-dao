import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
} from '../../adapters';
import { thrownAsFailure } from '../../shared/host-effect';
import type { createApplyWriter } from '../apply-writer';

import type { ResetRepairPlan } from './reset-plan';
import type { MaintenanceRead, MaintenanceRepairPlan } from './repair-plan';

/** Console/Sentry-only: the final durable inspection does not show the planned result. */
export class WorkshopTavernMaintenanceVerificationError extends TypeError {
  constructor(
    readonly check: 'character' | 'bindings' | 'detached' | 'deleted' | 'kept' | 'regexes' | 'scripts' | 'core' | 'postcondition',
    options?: ErrorOptions,
  ) {
    super(`Installation maintenance verification failed: ${check}`, options);
    this.name = 'WorkshopTavernMaintenanceVerificationError';
  }
}

/** The same primary link and the same additional links in the same order. */
function sameBindings(a: WorkshopTavernCharacterBindings, b: WorkshopTavernCharacterBindings): boolean {
  return a.primary === b.primary
    && a.additional.length === b.additional.length
    && a.additional.every((name, index) => b.additional[index] === name);
}

/**
 * Persists a prepared plan from its admitted preflight, in the plan's fixed
 * order: restore and clean up, detach, rebind, delete. `write` fences and records every host call;
 * `stage` names the step a failure belongs to before it starts.
 */
export const persistMaintenancePlan = Effect.fn('tavern.maintenance.persist')(function* (input: Readonly<{
  adapter: WorkshopTavernAdapter;
  plan: Pick<MaintenanceRepairPlan, 'characterId' | 'bindings' | 'targetBindings' | 'regexRemovals' | 'scriptRemovals' | 'detaches' | 'deletes'>
    & Partial<Pick<ResetRepairPlan, 'coreWorldbooks' | 'coreRegexUpdates' | 'coreScriptUpdates'>>;
  preflight: Pick<MaintenanceRead, 'regexes' | 'scripts' | 'books'>;
  write: ReturnType<typeof createApplyWriter>['write'];
  stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void;
}>): Effect.fn.Return<void, unknown> {
  const { adapter, plan, preflight, write, stage } = input;
  const expected = (name: string) => {
    const book = preflight.books.get(name);
    if (book === undefined) throw new TypeError('Maintenance preflight did not read a touched Worldbook');
    return book;
  };
  for (const restore of plan.coreWorldbooks ?? []) {
    stage({ stage: 'apply-write', field: 'worldbook' });
    // In place, as apply writes built-ins: every other entry and field stays as stored.
    yield* write('primary-worldbook', (assertCanSubmit) => adapter.setWorldbookEntriesEnabled(
      restore.name, restore.changes, expected(restore.name), assertCanSubmit,
    ));
  }
  if (plan.regexRemovals.length || plan.coreRegexUpdates?.length) {
    if (!preflight.regexes) throw new TypeError('Maintenance preflight did not capture character Regexes');
    stage({ stage: 'apply-write', field: 'regexes' });
    yield* write('character-regexes', (assertCanSubmit) => adapter.mutateCharacterRegexes({
      capture: preflight.regexes!,
      removals: plan.regexRemovals,
      updates: plan.coreRegexUpdates?.map(({ expected, regex }) => ({
        kind: 'content' as const, expected, regex, preserveUnknownFields: true,
      })) ?? [],
      // Maintenance never reorders surviving Regexes.
      managedOrderIds: [],
    }, assertCanSubmit));
  }
  if (plan.scriptRemovals.length || plan.coreScriptUpdates?.length) {
    if (!preflight.scripts) throw new TypeError('Maintenance preflight did not capture character Scripts');
    stage({ stage: 'apply-write', field: 'character-scripts' });
    yield* write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: preflight.scripts!.target,
      expectedRawTrees: preflight.scripts!.rawTrees,
      removals: plan.scriptRemovals,
      updates: plan.coreScriptUpdates?.map(({ script }) => ({ kind: 'content' as const, existing: true, script })) ?? [],
    }, assertCanSubmit));
  }
  for (const name of plan.detaches) {
    const book = expected(name);
    stage({ stage: 'apply-write', field: 'worldbook-control-entry' });
    // The owner removes only the Binding from the raw book: the Ledger, user
    // entries and unmodelled fields stay as stored.
    yield* write('managed-worldbook', (assertCanSubmit) => adapter.detachWorldbookBinding(name, book, assertCanSubmit));
  }
  if (!sameBindings(plan.bindings, plan.targetBindings)) {
    stage({ stage: 'apply-write', field: 'worldbook-bindings' });
    yield* write('character-binding', (assertCanSubmit) => adapter.rebindCurrentCharacter(
      plan.characterId, plan.bindings, plan.targetBindings, assertCanSubmit,
    ));
  }
  for (const name of plan.deletes) {
    const book = expected(name);
    stage({ stage: 'apply-write', field: 'worldbook' });
    // The owner rereads the book right before deleting it.
    yield* write('worldbook-deletion', (assertCanSubmit) => adapter.deleteWorldbook(name, book, assertCanSubmit));
  }
}, thrownAsFailure);

/**
 * What every cleanup must show: the same card, links as planned, deleted books and removed
 * extensions gone, and detached books stored exactly as prepared without their Binding.
 */
export function assertCleanupApplied(
  plan: Pick<MaintenanceRepairPlan, 'characterId' | 'targetBindings' | 'detachedFingerprints' | 'deletes' | 'regexRemovals' | 'scriptRemovals'>,
  final: MaintenanceRead,
): void {
  const { scan } = final.view.observation;
  const fail = (check: WorkshopTavernMaintenanceVerificationError['check']): never => {
    throw new WorkshopTavernMaintenanceVerificationError(check);
  };
  if (scan.characterId !== plan.characterId) fail('character');
  const names = new Set(scan.workshopWorldbookNames);
  if (plan.deletes.some((name) => names.has(name))) fail('deleted');
  if (!sameBindings(scan.bindings, plan.targetBindings)) fail('bindings');
  for (const [name, fingerprint] of plan.detachedFingerprints) {
    // The whole persisted book: only the Binding is gone, every Ledger, user
    // entry and unmodelled field is as prepared.
    if (final.books.get(name)?.rawFingerprint !== fingerprint) fail('detached');
  }
  // A collection that cannot be read proves no removal.
  if (plan.regexRemovals.length > 0) {
    const remaining = final.regexes && new Set(final.regexes.regexes.map(({ id }) => id));
    if (!remaining || plan.regexRemovals.some(({ expected }) => remaining.has(expected.id))) fail('regexes');
  }
  if (plan.scriptRemovals.length > 0) {
    const remaining = final.scripts && new Set(final.scripts.trees.flatMap((tree) => tree.kind === 'script' ? [tree.script.id] : []));
    if (!remaining || plan.scriptRemovals.some((id) => remaining.has(id))) fail('scripts');
  }
}

/**
 * The final durable inspection must show every planned change: deleted books
 * gone, the card's links exactly as planned, detached books stored exactly as
 * prepared without their Binding, and, when the plan changed the current
 * card, its ownership postcondition.
 */
export function verifyMaintenanceResult(
  plan: MaintenanceRepairPlan,
  final: MaintenanceRead,
): void {
  assertCleanupApplied(plan, final);
  if (plan.touchesCurrentCard && !final.view.currentCard.healthy) {
    throw new WorkshopTavernMaintenanceVerificationError('postcondition');
  }
}
