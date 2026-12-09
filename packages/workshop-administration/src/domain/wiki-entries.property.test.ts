import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import { WIKI_ENTRY_TEXT_LIMITS } from '@daoyuan/content/wiki-dataset/entry-content';

import {
  WIKI_ENTRY_REVISION_COMMAND_MAX_BYTES,
  wikiEntryRevisionCommandSchema,
} from './wiki-entries';

const utf8 = new TextEncoder();

/**
 * Code units by what JSON spends on them: 1 byte, 2 for an escaped quote, 3
 * for CJK, 2 per unit of an astral pair, 6 for an escaped lone surrogate, and
 * 6 for a control character (free text only).
 */
const LINE_UNITS = ['a', '"', '中', '😀', '\uD800'] as const;
const FREE_TEXT_UNITS = [...LINE_UNITS, '\u0001'] as const;

/** Exactly `length` code units of `unit`, after a distinguishing prefix. */
function fill(prefix: string, unit: string, length: number): string {
  const body = unit.repeat(Math.ceil(length / unit.length));
  const text = `${prefix}${body}`.slice(0, length);
  // Never end on half of a pair, which a later slice would turn into a lone surrogate of another cost.
  return /[\uD800-\uDBFF]$/u.test(text) && unit.length === 2 ? `${text.slice(0, -1)}a` : text;
}

/** A field's length: the limit itself most of the time, since the bound is about the largest commands. */
const lengthArb = (max: number) => fc.oneof(
  { weight: 3, arbitrary: fc.constant(max) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max }) },
);

const lines = (count: number, unit: string, length: number) => (
  Array.from({ length: count }, (_, index) => fill(`${index}-`, unit, Math.max(length, `${index}-`.length + 1)))
);

const commandArb = fc.record({
  lineUnit: fc.constantFrom(...LINE_UNITS),
  freeUnit: fc.constantFrom(...FREE_TEXT_UNITS),
  kind: fc.constantFrom('character', 'lore'),
  title: lengthArb(WIKI_ENTRY_TEXT_LIMITS.title),
  aliases: lengthArb(WIKI_ENTRY_TEXT_LIMITS.aliases),
  keywords: lengthArb(WIKI_ENTRY_TEXT_LIMITS.keywords),
  name: lengthArb(WIKI_ENTRY_TEXT_LIMITS.name),
  summary: lengthArb(WIKI_ENTRY_TEXT_LIMITS.summary),
  body: lengthArb(WIKI_ENTRY_TEXT_LIMITS.body),
  extras: lengthArb(WIKI_ENTRY_TEXT_LIMITS.extras),
}).map(({ lineUnit, freeUnit, kind, ...length }) => {
  const shared = {
    title: fill('', lineUnit, length.title),
    aliases: lines(length.aliases, lineUnit, length.name),
    keywords: lines(length.keywords, lineUnit, length.name),
    summary: fill('', freeUnit, length.summary),
    body: fill('', freeUnit, length.body),
  };
  const content = kind === 'character'
    ? {
        ...shared,
        kind,
        facets: Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS.map((field) => [
          field,
          fill('', lineUnit, WIKI_ENTRY_TEXT_LIMITS.title),
        ])),
        extras: Object.fromEntries(Array.from({ length: length.extras }, (_, index) => [
          fill(`x${index}-`, lineUnit, length.name),
          fill('', lineUnit, WIKI_ENTRY_TEXT_LIMITS.title),
        ])),
      }
    : { ...shared, kind, category: fill('c', lineUnit, length.name) };
  return {
    schemaVersion: 1,
    data: {
      operationId: '018f0000-0000-7000-8000-000000000001',
      base: '018f0000-0000-7000-8000-000000000002',
      action: { type: 'save', content },
    },
  };
});

describe('Wiki entry revision command size', () => {
  it('fits every revision command the schema accepts within the request bound', () => {
    fc.assert(
      fc.property(commandArb, (command) => {
        const parsed = wikiEntryRevisionCommandSchema.safeParse(command);
        // The generator writes only commands within the text limits.
        expect(parsed.success, JSON.stringify(parsed.error?.issues.slice(0, 2))).toBe(true);
        expect(utf8.encode(JSON.stringify(command)).byteLength)
          .toBeLessThanOrEqual(WIKI_ENTRY_REVISION_COMMAND_MAX_BYTES);
      }),
      { numRuns: 40, seed: 20261214 },
    );
  });
});
