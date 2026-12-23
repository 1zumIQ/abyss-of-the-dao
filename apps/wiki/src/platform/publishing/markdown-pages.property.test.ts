import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { characterPath } from '@daoyuan/content/character/routes';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/content/lore/routes';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { workshopEntryPath, workshopListPath, WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { WIKI_ENTRY_KINDS } from '@daoyuan/content/wiki-dataset/identity';
import { fortuneIndexPath } from '@daoyuan/content/fortune/routes';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import { markdownPathOfPage } from './markdown-pages';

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
const listPath = fc.oneof(
  version.map((key) => `/${key}`),
  version.map(loreIndexPath),
  version.map(fortuneIndexPath),
  fc.tuple(version, fc.constantFrom(...LORE_CATEGORIES)).map(([key, category]) => loreCategoryPath(key, category)),
  fc.constantFrom(WORKSHOP_WIKI_PATH, ...WIKI_ENTRY_KINDS.map(workshopListPath)),
);

describe('Markdown documents of pages', () => {
  it('gives every built list and detail page its document under /md, whatever its language', () => {
    fc.assert(
      fc.property(fc.oneof(detailPath, listPath), fc.constantFrom(...SUPPORTED_LOCALES), (path, locale) => {
        expect(markdownPathOfPage(requestPath(localizedPathname(path, locale)))).toBe(`/md${requestPath(path)}`);
      }),
      { numRuns: 300, seed: 20261232 },
    );
  });

  it('gives none to a path below a detail page, a transport or a document', () => {
    const elsewhere = fc.tuple(detailPath, fc.constantFrom('/embed', '/modal', '/md'))
      .chain(([path, prefix]) => fc.constantFrom(`${path}/extra`, `${prefix}${path}`));
    fc.assert(
      fc.property(elsewhere, (path) => {
        expect(markdownPathOfPage(requestPath(path))).toBeNull();
      }),
      { numRuns: 200, seed: 20261233 },
    );
  });
});
