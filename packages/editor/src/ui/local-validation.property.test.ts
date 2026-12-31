import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import { localEntryIssues } from './local-validation';

function blankEntry(type: 'worldbook' | 'character'): WorkshopEntityEntry<WorkshopDraftAddedEntry> {
  const { draft, entryId } = createDraftEntry(createBlankAuthoringDraft('Snow'), { type, label: '条目' }, {
    entryId: () => 'entry_01890d57-02d8-7cc1-98a1-123456789a01',
    regexId: () => '01890d57-02d8-4cc1-98a1-123456789a01',
  });
  return draft.entries[entryId] as WorkshopEntityEntry<WorkshopDraftAddedEntry>;
}

/** Every leaf path of a JSON value, so an edit can land on any field an author types into. */
function leafPaths(value: unknown, prefix: readonly (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value)) return value.length === 0 ? [[...prefix]] : value.flatMap((item, index) => leafPaths(item, [...prefix, index]));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => leafPaths(item, [...prefix, key]));
  }
  return [[...prefix]];
}

function withValueAt(value: unknown, path: readonly (string | number)[], replacement: unknown): unknown {
  if (path.length === 0) return replacement;
  const [head, ...rest] = path;
  const copy = (Array.isArray(value) ? [...value] : { ...(value as object) }) as Record<string | number, unknown>;
  copy[head!] = withValueAt(copy[head!], rest, replacement);
  return copy;
}

// What a half-typed field can hold, within its declared type: blank or padded text,
// a number field still holding typed text (the Draft allows that transiently), or an
// out-of-range number.
const typedTextArb = fc.constantFrom('', ' ', ' 雪', '雪 ', 'abc', '\u0000', '😀', '\r\n');
const typedNumberArb = fc.oneof(fc.integer({ min: -5, max: 2_000_000 }), fc.constantFrom('', '1e3', '-1', 'abc'));

function typedReplacement(current: unknown, choice: number, text: string, number: number | string): unknown {
  if (typeof current === 'string') return text;
  if (typeof current === 'number') return number;
  if (typeof current === 'boolean') return choice % 2 === 0;
  if (Array.isArray(current)) return choice % 2 === 0 ? [] : [text, text];
  return current;
}

describe('Editor local entry issues', () => {
  it('lists each issue once and never throws, whatever the author has typed into any fields', () => {
    const blanks = [blankEntry('worldbook'), blankEntry('character')];
    fc.assert(
      fc.property(
        fc.constantFrom(0, 1),
        fc.array(fc.tuple(fc.nat(), fc.nat(), typedTextArb, typedNumberArb), { minLength: 1, maxLength: 4 }),
        fc.constantFrom(...SUPPORTED_LOCALES),
        (blankIndex, edits, locale) => {
          const blank = blanks[blankIndex]!;
          const paths = leafPaths(blank.content);
          const content = edits.reduce<unknown>(
            (current, [pick, choice, text, number]) => {
              const path = paths[pick % paths.length]!;
              const leaf = path.reduce<unknown>((value, key) => (value as Record<string | number, unknown>)[key], blank.content);
              return withValueAt(current, path, typedReplacement(leaf, choice, text, number));
            },
            blank.content,
          );
          const issues = localEntryIssues({ ...blank, content } as WorkshopEntityEntry<WorkshopDraftAddedEntry>, locale);
          const identities = issues.map(({ pointer, message, severity }) => JSON.stringify([pointer, message, severity]));
          expect(new Set(identities).size).toBe(identities.length);
          for (const { pointer } of issues) expect(pointer === '' || pointer.startsWith('/')).toBe(true);
        },
      ),
      { numRuns: 200, seed: 20261219 },
    );
  });
});
