import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/domain/tavern';
import { collectTavernHelperScriptIdsV1 } from '@daoyuan/domain/tavern/helper-script';
import * as Effect from 'effect/Effect';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
} from '../../adapters';
import { thrownAsFailure } from '../../shared/host-effect';
import type { createApplyWriter } from '../apply-writer';

import type { MaintenanceRead, MaintenanceRepairPlan } from './repair-plan';

/** Console/Sentry-only: the final durable inspection does not show the planned result. */
export class WorkshopTavernMaintenanceVerificationError extends TypeError {
  constructor(
    readonly check: 'character' | 'bindings' | 'detached' | 'deleted' | 'postcondition' | 'extensions' | 'preserved' | 'core',
    options?: ErrorOptions,
  ) {
    super(`Installation maintenance verification failed: ${check}`, options);
    this.name = 'WorkshopTavernMaintenanceVerificationError';
  }
}

/** The same primary link and the same additional links in the same order. */
export function sameBindings(a: WorkshopTavernCharacterBindings, b: WorkshopTavernCharacterBindings): boolean {
  return a.primary === b.primary
    && a.additional.length === b.additional.length
    && a.additional.every((name, index) => b.additional[index] === name);
}

/**
 * Persists a prepared plan from its admitted preflight, in the plan's fixed
 * order: detach, rebind, delete. `write` fences and records every host call;
 * `stage` names the step a failure belongs to before it starts.
 */
export const persistMaintenancePlan = Effect.fn('tavern.maintenance.persist')(function* (input: Readonly<{
  adapter: WorkshopTavernAdapter;
  plan: MaintenanceRepairPlan;
  preflight: MaintenanceRead;
  write: ReturnType<typeof createApplyWriter>['write'];
  stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void;
}>): Effect.fn.Return<void, unknown> {
  const { adapter, plan, preflight, write, stage } = input;
  const { regexes, scripts } = preflight;
  if (plan.regexRemovals.length > 0) {
    if (!regexes) throw new TypeError('Maintenance preflight did not capture character Regexes');
    stage({ stage: 'apply-write', field: 'regexes' });
    yield* write('character-regexes', (assertCanSubmit) => adapter.mutateCharacterRegexes({
      capture: regexes,
      removals: plan.regexRemovals.map((expected) => ({ expected })),
      updates: [],
      managedOrderIds: [],
    }, assertCanSubmit));
  }
  if (plan.scriptRemovals.length > 0) {
    if (!scripts) throw new TypeError('Maintenance preflight did not capture character Scripts');
    stage({ stage: 'apply-write', field: 'character-scripts' });
    yield* write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: scripts.target,
      expectedRawTrees: scripts.rawTrees,
      removals: plan.scriptRemovals,
      updates: [],
    }, assertCanSubmit));
  }
  const expected = (name: string) => {
    const book = preflight.books.get(name);
    if (book === undefined) throw new TypeError('Maintenance preflight did not read a touched Worldbook');
    return book;
  };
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
      plan.characterId, preflight.view.observation.scan.bindings, plan.targetBindings, assertCanSubmit,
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
 * The final durable inspection must show every planned change: deleted books
 * gone, the card's links exactly as planned, detached books stored exactly as
 * prepared without their Binding, and, when the plan changed the current
 * card, its ownership postcondition.
 */
export function verifyMaintenanceResult(
  plan: MaintenanceRepairPlan,
  final: MaintenanceRead,
): void {
  const { scan } = final.view.observation;
  if (scan.characterId !== plan.characterId) throw new WorkshopTavernMaintenanceVerificationError('character');
  const names = new Set(scan.workshopWorldbookNames);
  const regexIds = new Set(final.regexes?.byId.keys());
  const scriptIds = new Set(final.scripts ? collectTavernHelperScriptIdsV1(final.scripts.rawTrees) : []);
  if (plan.regexRemovals.some(({ id }) => regexIds.has(id)) || plan.scriptRemovals.some((id) => scriptIds.has(id))) {
    throw new WorkshopTavernMaintenanceVerificationError('extensions');
  }
  if (plan.deletes.some((name) => names.has(name))) {
    throw new WorkshopTavernMaintenanceVerificationError('deleted');
  }
  if (!sameBindings(scan.bindings, plan.targetBindings)) {
    throw new WorkshopTavernMaintenanceVerificationError('bindings');
  }
  for (const name of plan.detaches) {
    // The whole persisted book: only the Binding is gone, every Ledger, user
    // entry and unmodelled field is as prepared.
    if (final.books.get(name)?.rawFingerprint !== plan.detachedFingerprints.get(name)) {
      throw new WorkshopTavernMaintenanceVerificationError('detached');
    }
  }
  if (plan.touchesCurrentCard && !final.view.currentCard.healthy) {
    throw new WorkshopTavernMaintenanceVerificationError('postcondition');
  }
}
