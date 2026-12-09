// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { readTavernWorkload } from './host-workload';

const FOCUSED_LIMIT = 16;
const PACKAGE_ID = 'mod:pub.fixture';
const ENTRY_ID = 'entry_failed';
const MARKER = `[MOD][Fixture][1.0.0][${PACKAGE_ID}#0123456789abcdef][${ENTRY_ID}]`;

function host(regex: readonly unknown[]): Window {
  const context = { extensionSettings: { disabledExtensions: [], regex } };
  return { SillyTavern: { getContext: () => context } } as unknown as Window;
}

type RegexItem = Readonly<{
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  disabled: boolean;
}>;

const idPool = Array.from({ length: 8 }, (_, index) => `regex-${index}`);
const regexArb = fc.record({
  id: fc.oneof(fc.constantFrom(...idPool), fc.constantFrom('other-a', 'other-b')),
  scriptName: fc.constantFrom(MARKER, 'Plain', `[${PACKAGE_ID}#x][entry_other]`, `prefix ${MARKER}`),
  findRegex: fc.string({ maxLength: 12 }),
  replaceString: fc.string({ maxLength: 12 }),
  disabled: fc.boolean(),
});
// Marker-only matches ahead of everything else, the shape that once crowded named IDs out.
const markerOnlyArb = fc.record({
  id: fc.constantFrom('marker-a', 'marker-b', 'marker-c'),
  scriptName: fc.constant(MARKER),
  findRegex: fc.string({ maxLength: 4 }),
  replaceString: fc.constant(''),
  disabled: fc.boolean(),
});
const listArb = fc.tuple(
  fc.array(markerOnlyArb, { maxLength: 30, size: 'max' }),
  fc.array(regexArb, { maxLength: 30, size: 'max' }),
).map(([prefix, rest]) => [...prefix, ...rest]);
const focusArb = fc.record({
  regexIds: fc.uniqueArray(fc.constantFrom(...idPool, 'missing-a', 'missing-b'), { maxLength: 6 }),
  entry: fc.option(fc.constant({ packageId: PACKAGE_ID, entryId: ENTRY_ID }), { nil: null }),
});

function isMarker(name: string, entry: { packageId: string; entryId: string } | null): boolean {
  return entry !== null && name.endsWith(`[${entry.entryId}]`) && name.includes(`[${entry.packageId}#`);
}

describe('Tavern workload focus', () => {
  it('reports a focused Regex ID as not found exactly when no readable item carries it', () => {
    fc.assert(
      fc.property(listArb, focusArb, (items, focus) => {
        const result = readTavernWorkload(host(items), focus);
        const present = new Set(items.map(({ id }) => id));
        expect(result).toMatchObject({
          focus: { regexIdsNotFound: focus.regexIds.filter((id) => !present.has(id)) },
        });
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('caps the focused list without dropping ID matches for marker-only matches', () => {
    fc.assert(
      fc.property(listArb, focusArb, (items: readonly RegexItem[], focus) => {
        const global = readTavernWorkload(host(items), focus)?.regex.global;
        const matches = items.flatMap((item, index) => {
          const byId = focus.regexIds.includes(item.id);
          const byMarker = isMarker(item.scriptName, focus.entry);
          return byId || byMarker ? [{ position: index + 1, byId }] : [];
        });
        const idPositions = matches.filter(({ byId }) => byId).map(({ position }) => position);
        const focused = global?.focused ?? [];
        const positions = focused.map(({ position }) => position);

        expect(focused.length).toBe(Math.min(FOCUSED_LIMIT, matches.length));
        expect(global?.omittedFocusedItems).toBe(matches.length - focused.length);
        expect(positions).toEqual([...positions].sort((left, right) => left - right));
        for (const position of idPositions.slice(0, FOCUSED_LIMIT)) expect(positions).toContain(position);
        for (const position of positions) expect(matches.map((match) => match.position)).toContain(position);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  it('keeps exact totals and at most the five largest items', () => {
    fc.assert(
      fc.property(listArb, (items: readonly RegexItem[]) => {
        const global = readTavernWorkload(host(items))?.regex.global;
        const sizes = items.map(({ findRegex, replaceString }) => findRegex.length + replaceString.length);
        expect(global).toMatchObject({
          count: items.length,
          configuredEnabledCount: items.filter(({ disabled }) => !disabled).length,
          contentChars: sizes.reduce((sum, size) => sum + size, 0),
          omittedItems: items.length - Math.min(5, items.length),
        });
        expect(global?.largest.map(({ contentChars }) => contentChars))
          .toEqual([...sizes].sort((left, right) => right - left).slice(0, 5));
      }),
      { numRuns: 150, seed: 20261210 },
    );
  });
});
