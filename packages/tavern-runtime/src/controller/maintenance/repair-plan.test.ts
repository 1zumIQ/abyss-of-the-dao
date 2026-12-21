import { describe, expect, it } from 'vitest';

import { cleanupReferences, type MaintenanceRead } from './repair-plan';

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
