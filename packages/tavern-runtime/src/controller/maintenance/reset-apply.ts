import { omitTavernHelperScriptRuntimeStateV1 } from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { isHostRecord as isRecord } from '../../host-operations/values';

import { assertCleanupApplied, WorkshopTavernMaintenanceVerificationError } from './repair-apply';
import type { ResetRead, ResetRepairPlan } from './reset-plan';

/** Both sides without what a running script rewrites: a script that restarts may change its own data at once. */
function sameScript(actual: unknown, expected: unknown): boolean {
  return canonicalJsonEquals(
    omitTavernHelperScriptRuntimeStateV1(actual),
    omitTavernHelperScriptRuntimeStateV1(expected),
  );
}

/**
 * The final durable read must show the deletion boundary, every restored built-in, every kept
 * extension, and a card no book still claims: one that does would block its next read.
 */
export function verifyResetResult(plan: ResetRepairPlan, final: ResetRead): void {
  assertCleanupApplied(plan, final);
  const books = new Set(final.view.observation.scan.workshopWorldbookNames);
  if (plan.kept.some((name) => !books.has(name))) throw new WorkshopTavernMaintenanceVerificationError('kept');
  for (const restore of plan.coreWorldbooks) {
    if (!canonicalJsonEquals(final.books.get(restore.name)?.entries ?? null, restore.entries)) {
      throw new WorkshopTavernMaintenanceVerificationError('core');
    }
  }
  const updatedRegexes = new Map(plan.coreRegexUpdates.map(({ regex }) => [regex.id, regex]));
  const removedRegexes = new Set(plan.regexRemovals.map(({ expected }) => expected.id));
  for (const expected of plan.expectedRegexes) {
    if (removedRegexes.has(expected.id)) continue;
    const updated = updatedRegexes.get(expected.id);
    const actual = final.regexes?.regexes.find(({ id }) => id === expected.id);
    if (actual === undefined || !canonicalJsonEquals(actual, updated ?? expected)) {
      throw new WorkshopTavernMaintenanceVerificationError(updated ? 'core' : 'regexes');
    }
  }
  const updatedScripts = new Set(plan.coreScriptUpdates.map(({ script }) => script.id));
  for (const { script } of plan.coreScriptUpdates) {
    const actual = final.scripts?.trees.find((tree) => tree.kind === 'script' && tree.script.id === script.id);
    if (actual?.kind !== 'script' || !sameScript(actual.script, script)) {
      throw new WorkshopTavernMaintenanceVerificationError('core');
    }
  }
  const removedScripts = new Set(plan.scriptRemovals);
  for (const expected of plan.expectedScripts) {
    if (!isRecord(expected) || typeof expected.id !== 'string'
      || removedScripts.has(expected.id) || updatedScripts.has(expected.id)) continue;
    const actual = final.scripts?.rawTrees.find((item) => isRecord(item) && item.id === expected.id);
    if (actual === undefined || !sameScript(actual, expected)) {
      throw new WorkshopTavernMaintenanceVerificationError('scripts');
    }
  }
  if (!final.view.currentCard.healthy) throw new WorkshopTavernMaintenanceVerificationError('postcondition');
}
