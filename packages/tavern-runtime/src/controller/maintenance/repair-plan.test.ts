import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopTavernAdapter } from '../../adapters';
import { persistMaintenancePlan } from './repair-apply';
import { cleanupReferences, planMaintenanceRepairs, type MaintenanceRead } from './repair-plan';
import type { ResetRepairPlan } from './reset-plan';

function readWith(records: readonly { worldbookName: string; ledger: unknown }[]): MaintenanceRead {
  return { view: { records } as never, books: new Map() };
}

describe('maintenance extension cleanup references', () => {
  it('keeps an extension still referenced by a retained installation', () => {
    const sharedRegex = '123e4567-e89b-42d3-a456-426614174001';
    const removedScript = '123e4567-e89b-42d3-a456-426614174002';
    const ledger = (entries: unknown[]) => ({ packages: [{ entries }] });
    const read = readWith([
      { worldbookName: 'removed', ledger: ledger([
        { kind: 'regex', regexId: sharedRegex },
        { kind: 'script', scriptId: removedScript },
      ]) },
      { worldbookName: 'retained', ledger: ledger([{ kind: 'regex', regexId: sharedRegex }]) },
    ]);

    const result = cleanupReferences(read, new Set(['removed']));

    expect([...result.regexIds]).toEqual([]);
    expect([...result.scriptIds]).toEqual([removedScript]);
  });
});

describe('installation deletion that removes a script', () => {
  const name = 'DaoYuan Workshop · removed';
  const scriptId = '123e4567-e89b-42d3-a456-426614174002';
  const record = {
    kind: 'book', worldbookName: name, actions: ['delete'],
    ledger: { packages: [{ entries: [{ kind: 'script', scriptId }] }] },
  };
  const plan = (state: object) => Effect.runPromise(planMaintenanceRepairs({
    view: { records: [record], observation: { scan: {
      characterId: 'alice.png', bindings: { primary: null, additional: [] }, workshopWorldbookNames: [name], books: [], omittedBookCount: 0,
    } } },
    books: new Map(),
    scripts: { trees: [{ kind: 'script', script: { id: scriptId } }], synchronized: true, activationSafe: true, ...state },
  } as unknown as MaintenanceRead, [{ op: 'delete', record }] as never));

  it('is prepared only while the owner would accept the script write', async () => {
    await expect(plan({})).resolves.toMatchObject({ deletes: [name], scriptRemovals: [scriptId] });
    await expect(plan({ synchronized: false })).rejects.toMatchObject({
      code: 'host-incompatible', diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
    });
  });
});

it('restores built-in primary entries in place against the preflight book', async () => {
  const book = { name: 'Card', entries: [], rawFingerprint: '{"fresh":1}', unusableItems: [] };
  const changes = [{ uid: 7, expectedEnabled: true, enabled: true, entry: { uid: 7 } }];
  const setWorldbookEntriesEnabled = vi.fn(() => Effect.succeed('submitted' as const));
  const replaceWorldbook = vi.fn();
  await Effect.runPromise(persistMaintenancePlan({
    adapter: { setWorldbookEntriesEnabled, replaceWorldbook } as unknown as WorkshopTavernAdapter,
    plan: {
      characterId: 'alice.png', bindings: { primary: 'Card', additional: [] }, targetBindings: { primary: 'Card', additional: [] },
      detaches: [], deletes: [], regexRemovals: [], scriptRemovals: [], coreRegexUpdates: [], coreScriptUpdates: [],
      coreWorldbooks: [{ name: 'Card', changes, entries: [] }],
    } as unknown as ResetRepairPlan,
    preflight: { books: new Map([['Card', book]]) },
    write: (_target, write) => write(() => {}) as never,
    stage: () => {},
  }));
  expect(setWorldbookEntriesEnabled).toHaveBeenCalledWith('Card', changes, book, expect.any(Function));
  expect(replaceWorldbook).not.toHaveBeenCalled();
});
