import { describe, expect, it } from 'vitest';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryDefaultEnabled,
  workshopEntryDefaultPointer,
  workshopEntryIdentityPointers,
  workshopReplacementEntries,
  type WorkshopEntryFactSource,
} from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_KINDS, type WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { parseJsonPointer } from '@daoyuan/schema/json-pointer';

const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow' };
const replacement = { type: 'regex', operation: 'replace', target, patch: [] } as const;
const addition = { type: 'regex', operation: 'add', content: {} } as const;
const historical = { type: 'regex', content: {} } as const;

const contents: Readonly<Record<WorkshopEntryKind, Record<string, unknown>>> = {
  worldbook: { displayName: 'Snow', mvuScope: 'update', worldbook: createDymodTestWorldbook(), images: [] },
  character: { displayName: 'Snow', mvuScope: 'plot', worldbook: createDymodTestWorldbook(), images: [] },
  regex: { id: '550e8400-e29b-41d4-a716-446655440000', scriptName: 'Snow Regex', disabled: false },
  script: { name: 'Round counter', enabled: true, content: 'export {}' },
};

/** The parent object and member name a pointer addresses in a content value. */
function locate(content: Record<string, unknown>, pointer: string): [Record<string, unknown>, string] {
  const tokens = parseJsonPointer(pointer);
  if (tokens === null || tokens.length === 0) throw new TypeError(`Expected a member pointer: ${pointer}`);
  const parent = tokens.slice(0, -1).reduce<Record<string, unknown>>(
    (value, token) => value[token] as Record<string, unknown>,
    content,
  );
  return [parent, tokens.at(-1)!];
}

describe('entry operations', () => {
  it('tells a replacement from an addition and from an entry without an operation', () => {
    expect(isWorkshopReplacementEntry(replacement)).toBe(true);
    expect(isWorkshopReplacementEntry(addition)).toBe(false);
    expect(isWorkshopReplacementEntry(historical)).toBe(false);
  });

  it('lists additions in key order, including entries of versions without operations', () => {
    expect(workshopAddedEntries({ zeta: addition, patched: replacement, alpha: historical })).toEqual([
      ['zeta', addition],
      ['alpha', historical],
    ]);
  });

  it('lists replacements by binary entry ID, independent of key order and locale', () => {
    // Binary order puts upper-case letters before lower-case ones.
    expect(workshopReplacementEntries({ b: replacement, added: addition, B: replacement, a: replacement })
      .map(([entryId]) => entryId)).toEqual(['B', 'a', 'b']);
  });
});

describe('entry patch facts', () => {
  it.each(WORKSHOP_ENTRY_KINDS)('names %s identity fields that its content holds', (kind) => {
    const pointers = workshopEntryIdentityPointers(kind);
    expect(pointers.length).toBeGreaterThan(0);
    for (const pointer of pointers) {
      const [parent, member] = locate(structuredClone(contents[kind]), pointer);
      expect(parent).toHaveProperty([member]);
    }
  });

  it.each(WORKSHOP_ENTRY_KINDS)('names the %s switch the author default reads', (kind) => {
    const content = structuredClone(contents[kind]);
    const before = workshopEntryDefaultEnabled({ type: kind, content } as WorkshopEntryFactSource);
    const [parent, member] = locate(content, workshopEntryDefaultPointer(kind));
    expect(typeof parent[member]).toBe('boolean');

    parent[member] = !parent[member];
    expect(workshopEntryDefaultEnabled({ type: kind, content } as WorkshopEntryFactSource)).toBe(!before);
  });
});
