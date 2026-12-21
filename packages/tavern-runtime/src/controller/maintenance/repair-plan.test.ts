import { describe, expect, it } from 'vitest';

import type { ClassifiedInstallationRecord } from './classify';
import { ledgerExtensionReferences } from './repair-plan';

function record(worldbookName: string, entries: unknown[]): ClassifiedInstallationRecord {
  return { worldbookName, ledger: { packages: [{ entries }] } } as never;
}

describe('maintenance extension cleanup references', () => {
  it('keeps an extension still referenced by a retained installation', () => {
    const sharedRegex = '123e4567-e89b-42d3-a456-426614174001';
    const removedScript = '123e4567-e89b-42d3-a456-426614174002';
    const records = [
      record('removed', [
        { kind: 'regex', regexId: sharedRegex },
        { kind: 'script', scriptId: removedScript },
      ]),
      record('retained', [{ kind: 'regex', regexId: sharedRegex }]),
    ];

    const { exclusive, retained } = ledgerExtensionReferences(records, new Set(['removed']));

    expect([...exclusive.regexIds]).toEqual([]);
    expect([...exclusive.scriptIds]).toEqual([removedScript]);
    expect([...retained.regexIds]).toEqual([sharedRegex]);
  });
});
