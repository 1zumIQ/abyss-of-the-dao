import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { characterPath } from '@daoyuan/content/character/routes';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/content/lore/routes';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { WIKI_ENTRY_KINDS } from '@daoyuan/content/wiki-dataset/identity';
import { negotiatedMarkdownPath } from './negotiated-routes';

const ORIGIN = 'https://wiki.example';
const version = fc.constantFrom(...REGISTERED_VERSION_KEYS);
// Names with path, query and fragment delimiters must stay one encoded segment.
const name = fc.string({ minLength: 1, maxLength: 8 }).filter((value) => value.trim().length > 0);

/** The pathname a request for this built path carries. */
const requestPath = (path: string) => new URL(path, ORIGIN).pathname;

const detailPath = fc.oneof(
  fc.tuple(version, name).map(([key, value]) => characterPath(key, value)),
  fc.tuple(version, fc.constantFrom(...LORE_CATEGORIES), fc.nat(9999), name)
    .map(([key, category, id, title]) => loreEntryPath(key, { id, category, title })),
  fc.tuple(fc.constantFrom(...WIKI_ENTRY_KINDS), fc.uuid({ version: 7 }))
    .map(([kind, uuid]) => workshopEntryPath(kind, `workshop:${uuid}`)),
);
const pagePath = fc.oneof(
  version.map((key) => `/${key}`),
  version.map(loreIndexPath),
  fc.tuple(version, fc.constantFrom(...LORE_CATEGORIES)).map(([key, category]) => loreCategoryPath(key, category)),
  fc.constantFrom(...WIKI_ENTRY_KINDS).map(workshopListPath),
  detailPath.map((path) => `${path}/extra`),
  fc.constantFrom('/changelog', '/llms.txt', '/md/negotiated/v1/characters/a'),
);

describe('Markdown content negotiation routes', () => {
  it('gives every built detail route a Markdown twin, and the home page llms.txt, only when enabled and accepted', () => {
    fc.assert(
      fc.property(fc.oneof(detailPath, fc.constant('/')), fc.boolean(), fc.boolean(), (path, accepts, enabled) => {
        const pathname = requestPath(path);
        const expected = accepts && enabled ? (pathname === '/' ? '/llms.txt' : `/md/negotiated${pathname}`) : undefined;
        expect(negotiatedMarkdownPath(pathname, accepts, enabled)).toBe(expected);
      }),
      { numRuns: 300, seed: 20261232 },
    );
  });

  it('never rewrites a list, index or other page', () => {
    fc.assert(
      fc.property(pagePath, (path) => {
        expect(negotiatedMarkdownPath(requestPath(path), true, true)).toBeUndefined();
      }),
      { numRuns: 200, seed: 20261233 },
    );
  });
});
