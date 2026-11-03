import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/domain/tavern';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
  WorkshopTavernWriteResult,
} from '../../adapters';
import { controlEntryKindOf } from '../../domain';
import type { ApplyWriteTarget } from '../failure-diagnostic';

import { inspectCurrentCardOwnership, type InstallationMaintenanceView } from './classify';
import type { MaintenanceRead, MaintenanceRepairPlan } from './repair-plan';

/** Console/Sentry-only: the final durable inspection does not show the planned result. */
export class WorkshopTavernMaintenanceVerificationError extends TypeError {
  constructor(
    readonly check: 'character' | 'bindings' | 'detached' | 'deleted' | 'postcondition',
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

type Write = (
  target: ApplyWriteTarget,
  operation: () => Promise<WorkshopTavernWriteResult>,
) => Promise<void>;

/**
 * Persists a prepared plan from its admitted preflight, in the plan's fixed
 * order: detach, rebind, delete. `write` fences and records every host call;
 * `stage` names the step a failure belongs to before it starts.
 */
export async function persistMaintenancePlan(input: Readonly<{
  adapter: WorkshopTavernAdapter;
  plan: MaintenanceRepairPlan;
  preflight: MaintenanceRead;
  write: Write;
  stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void;
}>): Promise<void> {
  const { adapter, plan, preflight, write, stage } = input;
  const expected = (name: string) => {
    const book = preflight.books.get(name);
    if (book === undefined) throw new TypeError('Maintenance preflight did not read a touched Worldbook');
    return book;
  };
  for (const name of plan.detaches) {
    const book = expected(name);
    stage({ stage: 'apply-write', field: 'worldbook-control-entry' });
    // Only the Binding goes: the Ledger and every user entry stay as captured.
    await write('managed-worldbook', () => adapter.replaceWorldbook(
      name,
      book,
      book.entries.filter((entry) => controlEntryKindOf(entry.name) !== 'binding'),
    ));
  }
  if (!sameBindings(plan.bindings, plan.targetBindings)) {
    stage({ stage: 'apply-write', field: 'worldbook-bindings' });
    await write('character-binding', async () => {
      await adapter.rebindCurrentCharacter(plan.characterId, preflight.view.observation.scan.bindings, plan.targetBindings);
    });
  }
  for (const name of plan.deletes) {
    const book = expected(name);
    stage({ stage: 'apply-write', field: 'worldbook' });
    // The owner rereads the book right before deleting it.
    await write('worldbook-deletion', async () => {
      await adapter.deleteWorldbook(name, book);
    });
  }
}

/**
 * The final durable inspection must show every planned change: deleted books
 * gone, the card's links exactly as planned, detached books without a
 * Binding but with every Ledger they had, and, when the plan changed the current card,
 * its ownership postcondition.
 */
export function verifyMaintenanceResult(
  plan: MaintenanceRepairPlan,
  view: InstallationMaintenanceView,
): void {
  const { scan } = view.observation;
  if (scan.characterId !== plan.characterId) throw new WorkshopTavernMaintenanceVerificationError('character');
  const names = new Set(scan.workshopWorldbookNames);
  if (plan.deletes.some((name) => names.has(name))) {
    throw new WorkshopTavernMaintenanceVerificationError('deleted');
  }
  if (!sameBindings(scan.bindings, plan.targetBindings)) {
    throw new WorkshopTavernMaintenanceVerificationError('bindings');
  }
  for (const name of plan.detaches) {
    const book = scan.books.find((candidate) => candidate.name === name);
    if (
      book?.status !== 'read'
      || book.controls.some(({ kind }) => kind === 'binding')
      || book.controls.filter(({ kind }) => kind === 'ledger').length !== plan.detachedLedgerCounts.get(name)
    ) {
      throw new WorkshopTavernMaintenanceVerificationError('detached');
    }
  }
  if (plan.touchesCurrentCard && !inspectCurrentCardOwnership(scan).healthy) {
    throw new WorkshopTavernMaintenanceVerificationError('postcondition');
  }
}
