import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { characterPath, decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { zoneOfPathname } from '@daoyuan/content/zones';

import { WIKI_ENTRY_KINDS } from './identity';
import {
  WIKI_EMBED_PATH_PREFIX,
  WORKSHOP_LIST_PACKAGE_PARAM,
  isBuiltinDetailPath,
  isWorkshopEntryPath,
  parseBuiltinDetailPath,
  parseWorkshopEntrySegment,
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
  workshopRouteKindOfPath,
} from './routes';

const hex = (length: number) => fc.string({ unit: fc.constantFrom(...'0123456789abcdef'), minLength: length, maxLength: length });
const uuidArb = fc.tuple(hex(8), hex(4), hex(4), hex(4), hex(12)).map((parts) => parts.join('-'));
const kindArb = fc.constantFrom(...WIKI_ENTRY_KINDS);
// Well-formed text with the characters a URL treats specially.
const textArb = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 12 }),
  fc.string({ unit: fc.constantFrom('a', '/', '?', '#', '&', '=', '+', '%', ' ', '.', ':'), maxLength: 12 }),
);

describe('Workshop Wiki routes', () => {
  it('reads back the kind and entry of every detail route it builds, inside no other zone', () => {
    fc.assert(
      fc.property(kindArb, uuidArb, (kind, uuid) => {
        const entryId = `workshop:${uuid}`;
        const path = workshopEntryPath(kind, entryId);
        const segments = path.split('/');

        expect(isWorkshopEntryPath(path)).toBe(true);
        expect(workshopRouteKindOfPath(path)).toBe(kind);
        expect(parseWorkshopEntrySegment(segments.at(-1)!)).toBe(entryId);
        expect(path.startsWith(`${workshopListPath(kind)}/`)).toBe(true);
        expect(workshopEntryEmbedPath(kind, entryId)).toBe(`${WIKI_EMBED_PATH_PREFIX}${path}`);
        expect(zoneOfPathname(path)).toBeNull();
        expect(zoneOfPathname(workshopEntryEmbedPath(kind, entryId))).toBeNull();
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });

  it('refuses a detail route for any ID that is not a lowercase Workshop entry ID', () => {
    const notWorkshopId = fc.oneof(
      uuidArb.map((uuid) => uuid.toUpperCase()).filter((uuid) => /[A-F]/u.test(uuid)).map((uuid) => `workshop:${uuid}`),
      uuidArb.map((uuid) => `wiki:${uuid}`),
      uuidArb.map((uuid) => uuid),
      uuidArb.map((uuid) => `workshop:${uuid}/x`),
      fc.integer({ min: 0, max: 999 }).map((number) => `wiki:${number}`),
      textArb,
    );
    fc.assert(
      fc.property(kindArb, notWorkshopId, (kind, entryId) => {
        expect(() => workshopEntryPath(kind, entryId)).toThrow(RangeError);
        expect(() => workshopEntryEditionPath(kind, entryId, '1.0.0')).toThrow(RangeError);
      }),
      { numRuns: 200, seed: 20261227 },
    );
  });

  it('carries any package ID and release version through its URL unchanged', () => {
    fc.assert(
      fc.property(kindArb, uuidArb, textArb, textArb, (kind, uuid, packageId, version) => {
        const list = new URL(workshopListPathOfPackage(kind, packageId), 'https://wiki.example');
        expect(list.pathname).toBe(workshopListPath(kind));
        expect(list.searchParams.getAll(WORKSHOP_LIST_PACKAGE_PARAM)).toEqual([packageId]);
        expect(workshopRouteKindOfPath(list.pathname)).toBe(kind);

        const edition = workshopEntryEditionPath(kind, `workshop:${uuid}`, version);
        const segments = edition.split('/');
        expect(segments).toHaveLength(8);
        expect(decodeURIComponent(segments.at(-1)!)).toBe(version);
        expect(segments.slice(0, -1).join('/')).toBe(`/api/v1/workshop-entries/${kind}/${uuid}/releases`);
      }),
      { numRuns: 200, seed: 20261228 },
    );
  });
});

describe('builtin detail routes', () => {
  const versionArb = fc.constantFrom(...PUBLISHED_VERSION_KEYS);
  const titleArb = fc.string({ unit: fc.constantFrom('林', 'a', '/', '~', '?', '#', '%', ' ', '-', '·'), minLength: 1, maxLength: 10 })
    .filter((title) => title.trim() === title);

  it('reads every character and Lore path the content routes build', () => {
    fc.assert(
      fc.property(versionArb, titleArb, fc.constantFrom(...LORE_CATEGORIES), fc.nat(999), (version, title, category, id) => {
        const character = parseBuiltinDetailPath(characterPath(version, title));
        expect(character).toMatchObject({ kind: 'character', version });
        expect(character?.kind === 'character' && decodeCharacterRouteName(character.name)).toBe(title);

        const lorePath = loreEntryPath(version, { id, category, title });
        expect(parseBuiltinDetailPath(lorePath)).toEqual({
          kind: 'lore', version, category: lorePath.split('/')[3], entry: lorePath.split('/')[4],
        });
        expect(isBuiltinDetailPath(lorePath)).toBe(true);
      }),
      { numRuns: 300, seed: 20261229 },
    );
  });

  it('reads no list, deeper, empty-segment or Workshop path', () => {
    fc.assert(
      fc.property(versionArb, uuidArb, (version, uuid) => {
        for (const path of [
          `/${version}`, `/${version}/characters`, `/${version}/characters/`, `/${version}/characters/a/b`,
          `/${version}/characters/a/`, `/${version}/lore/a`, `/${version}/lore//b`, `/${version}/lore/a/b/c`,
          `/en/${version}/characters/a`, `//${version}/characters/a`,
        ]) expect(parseBuiltinDetailPath(path)).toBeNull();
        for (const kind of WIKI_ENTRY_KINDS) expect(isBuiltinDetailPath(workshopEntryPath(kind, `workshop:${uuid}`))).toBe(false);
      }),
      { numRuns: 50, seed: 20261230 },
    );
  });
});
