import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/domain/tavern';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernAdapter } from '../../adapters';
import { thrownAsFailure } from '../../shared/host-effect';
import type { createApplyWriter } from '../apply-writer';
import type { ResetRead, ResetRepairPlan } from './reset-plan';

export class WorkshopTavernResetVerificationError extends TypeError {
  constructor(
    readonly check: 'character' | 'bindings' | 'worldbooks' | 'regexes' | 'scripts' | 'core',
    options?: ErrorOptions,
  ) {
    super(`Current-character reset verification failed: ${check}`, options);
    this.name = 'WorkshopTavernResetVerificationError';
  }
}

function sameBindings(a: ResetRepairPlan['bindings'], b: ResetRepairPlan['bindings']): boolean {
  return a.primary === b.primary
    && a.additional.length === b.additional.length
    && a.additional.every((name, index) => b.additional[index] === name);
}

export const persistResetPlan = Effect.fn('tavern.maintenance.persist-reset')(function* (input: Readonly<{
  adapter: WorkshopTavernAdapter;
  plan: ResetRepairPlan;
  preflight: ResetRead;
  write: ReturnType<typeof createApplyWriter>['write'];
  stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void;
}>): Effect.fn.Return<void, unknown> {
  const { adapter, plan, preflight, write, stage } = input;
  const regexCapture = preflight.regexes;
  const scriptCapture = preflight.scripts;
  for (const restore of plan.coreWorldbooks) {
    stage({ stage: 'apply-write', field: 'worldbook' });
    yield* write('primary-worldbook', (assertCanSubmit) => adapter.replaceWorldbook(
      restore.name,
      preflight.books.get(restore.name) ?? restore.expected,
      restore.entries,
      assertCanSubmit,
    ));
  }
  if (plan.coreRegexUpdates.length > 0) {
    if (!regexCapture) throw new TypeError('Reset preflight did not capture character Regexes');
    stage({ stage: 'apply-write', field: 'regexes' });
    yield* write('character-regexes', (assertCanSubmit) => adapter.mutateCharacterRegexes({
      capture: regexCapture,
      removals: [],
      updates: plan.coreRegexUpdates.map(({ expected, regex }) => ({
        kind: 'content' as const,
        expected,
        regex,
        preserveUnknownFields: true,
      })),
      managedOrderIds: regexCapture.regexes.map(({ id }) => id),
    }, assertCanSubmit));
  }
  if (plan.coreScriptUpdates.length > 0) {
    if (!scriptCapture) throw new TypeError('Reset preflight did not capture character Scripts');
    stage({ stage: 'apply-write', field: 'character-scripts' });
    yield* write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: scriptCapture.target,
      expectedRawTrees: scriptCapture.rawTrees,
      removals: [],
      updates: plan.coreScriptUpdates.map(({ script }) => ({ kind: 'content' as const, existing: true, script })),
    }, assertCanSubmit));
  }
  if (plan.regexRemovals.length > 0) {
    if (!regexCapture) throw new TypeError('Reset preflight did not capture character Regexes');
    stage({ stage: 'apply-write', field: 'regexes' });
    yield* write('character-regexes', (assertCanSubmit) => adapter.mutateCharacterRegexes({
      capture: regexCapture,
      removals: plan.regexRemovals,
      updates: [],
      managedOrderIds: regexCapture.regexes.map(({ id }) => id),
    }, assertCanSubmit));
  }
  if (plan.scriptRemovals.length > 0) {
    if (!scriptCapture) throw new TypeError('Reset preflight did not capture character Scripts');
    stage({ stage: 'apply-write', field: 'character-scripts' });
    yield* write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: scriptCapture.target,
      expectedRawTrees: scriptCapture.rawTrees,
      removals: plan.scriptRemovals,
      updates: [],
    }, assertCanSubmit));
  }
  if (!sameBindings(plan.bindings, plan.targetBindings)) {
    stage({ stage: 'apply-write', field: 'worldbook-bindings' });
    yield* write('character-binding', (assertCanSubmit) => adapter.rebindCurrentCharacter(
      plan.characterId,
      preflight.view.observation.scan.bindings,
      plan.targetBindings,
      assertCanSubmit,
    ));
  }
  for (const name of plan.deletes) {
    const expected = preflight.books.get(name);
    if (!expected) throw new TypeError('Reset preflight did not read a deleted Worldbook');
    stage({ stage: 'apply-write', field: 'worldbook' });
    yield* write('worldbook-deletion', (assertCanSubmit) => adapter.deleteWorldbook(name, expected, assertCanSubmit));
  }
}, thrownAsFailure);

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
