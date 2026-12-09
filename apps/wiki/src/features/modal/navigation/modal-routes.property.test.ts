import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { characterPath } from '@daoyuan/content/character/routes';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { safeDecodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  isRootModalSlotPath,
  parseCanonicalModalRoute,
  rootModalSlotPath,
} from './canonical-modal-route';
import {
  resolveModalCharacterSequence,
  type ModalCharacterSequenceEntry,
} from './character-sequence';
import {
  cleanModalRoutePath,
  decodeInternalRoutePath,
  internalRoutePathStorageCodec,
  parseModalRoutePath,
} from './route-path';

const ORIGIN = 'https://wiki.example';
// Characters that decide whether a path stays on the site or is split differently.
const pathChar = fc.constantFrom('/', '\\', '?', '#', '%', '.', ':', '@', '\t', '\n', '\u0000', '\u007f', ' ', 'a', '林', '𠀀');
const pathText = fc.array(fc.oneof(pathChar, fc.string({ maxLength: 2 })), { maxLength: 10 }).map((parts) => parts.join(''));
const segment = fc.string({ minLength: 1, maxLength: 6 }).map((value) => value.replace(/[/?#]/gu, '')).filter(Boolean);
const hash = fc.oneof(fc.constant(''), pathText.map((value) => `#${value}`));

describe('modal route paths', () => {
  it('accepts only paths that stay on the site, the same way in either stored form', () => {
    fc.assert(
      fc.property(pathText, (path) => {
        const accepted = decodeInternalRoutePath(path);
        if (accepted !== undefined) {
          expect(accepted).toBe(path);
          expect(new URL(path, ORIGIN).origin).toBe(ORIGIN);
        }
        const legacy = safeDecodeFrozenBytes(internalRoutePathStorageCodec, JSON.stringify(path));
        const envelope = safeDecodeFrozenBytes(internalRoutePathStorageCodec, JSON.stringify({ schemaVersion: 1, data: path }));
        expect(legacy.success).toBe(accepted !== undefined);
        expect(envelope.success).toBe(accepted !== undefined);
        if (envelope.success) expect(envelope.data.data).toBe(path);
      }),
      { numRuns: 300, seed: 20261220 },
    );
  });

  it('splits a path into pathname, query and hash that reassemble to it', () => {
    fc.assert(
      fc.property(pathText, (path) => {
        const { pathname, search, hash: fragment } = parseModalRoutePath(path);
        expect(pathname).not.toMatch(/[?#]/u);
        expect(search).not.toContain('#');
        expect(fragment === '' || fragment.startsWith('#')).toBe(true);
        const hadQuery = path.split('#', 1)[0]!.includes('?');
        expect(`${pathname}${hadQuery ? `?${search}` : ''}${fragment}`).toBe(path);
        expect(cleanModalRoutePath(cleanModalRoutePath(path))).toBe(cleanModalRoutePath(path));
        expect(cleanModalRoutePath(path)).toBe(`${pathname}${fragment}`);
      }),
      { numRuns: 300, seed: 20261221 },
    );
  });

  it('reads back the version, name and hash of a character route and its root Modal slot', () => {
    fc.assert(
      fc.property(fc.constantFrom(...REGISTERED_VERSION_KEYS), fc.string({ maxLength: 6 }), hash, (version, name, fragment) => {
        const route = parseCanonicalModalRoute(`${characterPath(version, name)}${fragment}`);
        if (name === '') {
          expect(route).toBeUndefined();
          return;
        }
        expect(route).toMatchObject({ kind: 'character', version, name: encodeURIComponent(name), hash: fragment });
        const slot = rootModalSlotPath(route!, '?q=1');
        expect(isRootModalSlotPath(parseModalRoutePath(slot).pathname)).toBe(true);
        expect(parseModalRoutePath(slot)).toEqual({
          pathname: `/modal${characterPath(version, name)}`,
          search: 'q=1',
          hash: fragment,
        });
      }),
      { numRuns: 200, seed: 20261222 },
    );
  });

  it('reads back the version, category and entry of a Lore route', () => {
    fc.assert(
      fc.property(fc.constantFrom(...REGISTERED_VERSION_KEYS), segment, segment, hash, (version, category, entry, fragment) => {
        const route = parseCanonicalModalRoute(`/${version}/lore/${category}/${entry}?x=1${fragment}`);
        expect(route).toMatchObject({ kind: 'lore', version, category, entry, hash: fragment, displayPath: `/${version}/lore/${category}/${entry}${fragment}` });
        expect(isRootModalSlotPath(parseModalRoutePath(rootModalSlotPath(route!)).pathname)).toBe(true);
      }),
      { numRuns: 200, seed: 20261223 },
    );
  });
});

describe('Modal character sequence', () => {
  const entries = fc.uniqueArray(fc.integer({ min: 0, max: 30 }), { maxLength: 8 })
    .map((ids) => ids.map((id): ModalCharacterSequenceEntry => ({ workshopEntryId: `e${id}` })));

  it('for every depth, support flag and length up to 3, steps only at the top level with more than one character', () => {
    for (const length of [0, 1, 2, 3]) {
      for (const depth of [0, 1, 2]) {
        for (const supports of [false, true]) {
          const sequence = Array.from({ length }, (_, index): ModalCharacterSequenceEntry => ({ workshopEntryId: `e${index}` }));
          const result = resolveModalCharacterSequence({
            current: { workshopEntryId: 'e0' },
            characterSequenceEntries: sequence,
            modalNavigationDepth: depth,
            supportsSequentialCharacterNavigation: supports,
          });
          const expected = supports && depth === 0 && length > 1;
          expect(result.canNavigate).toBe(expected);
          expect(result.previousEntry !== undefined).toBe(expected);
          expect(result.nextEntry !== undefined).toBe(expected);
        }
      }
    }
  });

  it('steps to the neighbours, wrapping around, so next then previous returns to the start', () => {
    fc.assert(
      fc.property(entries.filter((list) => list.length > 1), fc.nat(), (sequence, pick) => {
        const resolve = (current: ModalCharacterSequenceEntry) => resolveModalCharacterSequence({
          current,
          characterSequenceEntries: sequence,
          modalNavigationDepth: 0,
          supportsSequentialCharacterNavigation: true,
        });
        const index = pick % sequence.length;
        const result = resolve(sequence[index]!);
        expect(result.currentIndex).toBe(index);
        expect(result.nextEntry).toEqual(sequence[(index + 1) % sequence.length]);
        expect(result.previousEntry).toEqual(sequence[(index - 1 + sequence.length) % sequence.length]);
        expect(resolve(result.nextEntry!).previousEntry).toEqual(sequence[index]);
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });
});
