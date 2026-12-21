import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { ResetRead, ResetRepairPlan } from './reset-plan';
import { sameBindings } from './repair-apply';

export class WorkshopTavernResetVerificationError extends TypeError {
  constructor(
    readonly check: 'character' | 'bindings' | 'worldbooks' | 'regexes' | 'scripts' | 'core',
    options?: ErrorOptions,
  ) {
    super(`Current-character reset verification failed: ${check}`, options);
    this.name = 'WorkshopTavernResetVerificationError';
  }
}

export function verifyResetResult(plan: ResetRepairPlan, final: ResetRead): void {
  const scan = final.view.observation.scan;
  if (scan.characterId !== plan.characterId) throw new WorkshopTavernResetVerificationError('character');
  if (!sameBindings(scan.bindings, plan.targetBindings)) throw new WorkshopTavernResetVerificationError('bindings');
  const names = new Set(scan.workshopWorldbookNames);
  if (plan.deletes.some((name) => names.has(name))) throw new WorkshopTavernResetVerificationError('worldbooks');
  if (plan.regexRemovals.length > 0) {
    if (!final.regexes) throw new WorkshopTavernResetVerificationError('regexes');
    const remaining = new Set(final.regexes.regexes.map(({ id }) => id));
    if (plan.regexRemovals.some(({ expected }) => remaining.has(expected.id))) throw new WorkshopTavernResetVerificationError('regexes');
  }
  if (plan.scriptRemovals.length > 0) {
    if (!final.scripts) throw new WorkshopTavernResetVerificationError('scripts');
    const remaining = new Set(final.scripts.trees.flatMap(tree => tree.kind === 'script' ? [tree.script.id] : []));
    if (plan.scriptRemovals.some((id) => remaining.has(id))) throw new WorkshopTavernResetVerificationError('scripts');
  }
  for (const restore of plan.coreWorldbooks) {
    const book = final.books.get(restore.name);
    if (!book || !canonicalJsonEquals(book.entries, restore.entries)) throw new WorkshopTavernResetVerificationError('core');
  }
  if (plan.coreRegexUpdates.length > 0) {
    if (!final.regexes || plan.coreRegexUpdates.some(({ regex }) => {
      const actual = final.regexes!.regexes.find(({ id }) => id === regex.id);
      return actual === undefined || !canonicalJsonEquals(actual, regex);
    })) throw new WorkshopTavernResetVerificationError('core');
  }
  if (plan.coreScriptUpdates.length > 0) {
    if (!final.scripts || plan.coreScriptUpdates.some(({ script }) => {
      const actual = final.scripts!.trees.find(tree => tree.kind === 'script' && tree.script.id === script.id);
      return actual?.kind !== 'script' || !canonicalJsonEquals(actual.script, script);
    })) throw new WorkshopTavernResetVerificationError('core');
  }
  if (plan.expectedRegexes.length > 0) {
    const removed = new Set(plan.regexRemovals.map(({ expected }) => expected.id));
    const updated = new Set(plan.coreRegexUpdates.map(({ expected }) => expected.id));
    if (!final.regexes || plan.expectedRegexes.filter(({ id }) => !removed.has(id) && !updated.has(id)).some((expected) => {
      const actual = final.regexes!.regexes.find(({ id }) => id === expected.id);
      return actual === undefined || !canonicalJsonEquals(actual, expected);
    })) throw new WorkshopTavernResetVerificationError('regexes');
  }
  if (plan.expectedScripts.length > 0) {
    const removed = new Set(plan.scriptRemovals);
    const updated = new Set(plan.coreScriptUpdates.map(({ expected }) => expected.id));
    const expectedItems = plan.expectedScripts.filter((item): item is Readonly<{ id: string }> => (
      typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string'
    )).filter(({ id }) => !removed.has(id) && !updated.has(id));
    if (!final.scripts || expectedItems.some((expected) => {
      const actual = final.scripts!.rawTrees.find((item) => (
        typeof item === 'object' && item !== null && 'id' in item && item.id === expected.id
      ));
      return actual === undefined || !canonicalJsonEquals(actual, expected);
    })) {
      throw new WorkshopTavernResetVerificationError('scripts');
    }
  }
}
