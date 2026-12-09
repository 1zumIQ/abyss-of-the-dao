import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { diffCardSources, type CardSourceDiff } from './source-diff';

const textArb = fc.constantFrom('', '甲', '乙');
const worldbookEntryArb = fc.record({
  id: fc.nat(4),
  comment: textArb,
  content: textArb,
  enabled: fc.boolean(),
}, { requiredKeys: ['id'] });
const regexScriptArb = fc.record({
  id: fc.constantFrom('u1', 'u2', 'u3', 'u4'),
  scriptName: textArb,
  findRegex: textArb,
  replaceString: textArb,
  placement: fc.constantFrom([1], [2]),
}, { requiredKeys: ['id'] });

function cardArb(entries: fc.Arbitrary<unknown[]>, scripts: fc.Arbitrary<unknown[]>) {
  return fc.record({
    spec: fc.constantFrom('chara_card_v2', 'chara_card_v3'),
    data: fc.record({
      name: textArb,
      description: textArb,
      character_book: fc.record({ name: textArb, entries }),
      extensions: fc.record({
        regex_scripts: scripts,
        world: textArb,
        tavern_helper: fc.record({
          scripts: fc.uniqueArray(fc.record({ name: fc.constantFrom('s1', 's2', 's3'), content: textArb }), {
            selector: ({ name }) => name,
            maxLength: 3,
          }),
          variables: fc.constantFrom({}, { a: 1 }),
        }),
      }, { requiredKeys: ['regex_scripts'] }),
    }),
  });
}

/** A source whose Worldbook IDs and Regex UUIDs each name one entry. */
const uniqueCardArb = cardArb(
  fc.uniqueArray(worldbookEntryArb, { selector: ({ id }) => id, maxLength: 5 }),
  fc.uniqueArray(regexScriptArb, { selector: ({ id }) => id, maxLength: 4 }),
);
/** Any source the schema admits, including repeated IDs. */
const anyCardArb = cardArb(
  fc.array(worldbookEntryArb, { maxLength: 5 }),
  fc.array(regexScriptArb, { maxLength: 4 }),
);

const ids = (values: readonly Readonly<{ id: string | number }>[]) => values.map(({ id }) => String(id)).sort();
const settings = (values: CardSourceDiff['worldbook']['settingsChanged']) => values
  .map(({ id, fields }) => `${String(id)}:${fields.join(',')}`)
  .sort();

function isEmpty(diff: CardSourceDiff): boolean {
  return Object.values(diff.worldbook).every((values) => values.length === 0)
    && Object.values(diff.regex).every((values) => values.length === 0)
    && Object.values(diff.sourceScripts).every((values) => values.length === 0)
    && diff.fields.length === 0;
}

describe('card source diff', () => {
  it('reports the same changes in reverse when the two sources swap sides', () => {
    fc.assert(
      fc.property(uniqueCardArb, uniqueCardArb, (left, right) => {
        const forward = diffCardSources(left, right);
        const backward = diffCardSources(right, left);
        for (const collection of ['worldbook', 'regex'] as const) {
          expect(ids(forward[collection].added)).toEqual(ids(backward[collection].removed));
          expect(ids(forward[collection].removed)).toEqual(ids(backward[collection].added));
          expect(ids(forward[collection].renamed)).toEqual(ids(backward[collection].renamed));
          expect(ids(forward[collection].contentChanged)).toEqual(ids(backward[collection].contentChanged));
          expect(settings(forward[collection].settingsChanged)).toEqual(settings(backward[collection].settingsChanged));
        }
        expect([...forward.sourceScripts.added].sort()).toEqual([...backward.sourceScripts.removed].sort());
        expect([...forward.sourceScripts.changed].sort()).toEqual([...backward.sourceScripts.changed].sort());
        expect([...forward.fields].sort()).toEqual([...backward.fields].sort());
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('finds no change between a source with unique IDs and itself in any entry order', () => {
    fc.assert(
      fc.property(uniqueCardArb, fc.nat(), (card, rotation) => {
        const rotate = <T>(values: readonly T[]) => (values.length === 0
          ? [...values]
          : [...values.slice(rotation % values.length), ...values.slice(0, rotation % values.length)]);
        const reordered = {
          ...card,
          data: {
            ...card.data,
            character_book: { ...card.data.character_book, entries: rotate(card.data.character_book.entries) },
            extensions: { ...card.data.extensions, regex_scripts: rotate(card.data.extensions.regex_scripts) },
          },
        };
        expect(isEmpty(diffCardSources(card, card))).toBe(true);
        expect(isEmpty(diffCardSources(card, reordered))).toBe(true);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  // Counterexample: two Worldbook entries share ID 1 with different content
  // ({ id: 1, content: '' } and { id: 1, content: '甲' }); comparing that
  // source with itself reports entry 1 as content-changed, because each side
  // keeps only the last entry per ID while every entry is compared.
  it.fails('finds no change between a source and itself, even when IDs repeat', () => {
    fc.assert(
      fc.property(anyCardArb, (card) => {
        expect(isEmpty(diffCardSources(card, card))).toBe(true);
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });

  // Counterexample: `data.__proto__` set to { x: 1 } on one side only. The
  // schema parse drops the own `__proto__` key, so `fields` stays empty.
  it.fails('reports every changed card data field, whatever its name', () => {
    fc.assert(
      fc.property(fc.constantFrom('creator', 'constructor', 'toString', '__proto__'), fc.nat(3), (field, value) => {
        const card = (extra: string) => JSON.parse(
          `{"data":{${extra}"character_book":{"entries":[]},"extensions":{"regex_scripts":[]}}}`,
        ) as unknown;
        const diff = diffCardSources(card(''), card(`${JSON.stringify(field)}:{"x":${value}},`));
        expect(diff.fields).toEqual([`data.${field}`]);
      }),
      { numRuns: 100, seed: 20261211 },
    );
  });
});
