import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { directoryControllerUids } from '@daoyuan/card-data/bundles';
import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { injectionId } from '@daoyuan/content/workshop-identity';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { decodeSourceBookEntries } from '@daoyuan/data/source-json';
import { inspectWorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

import { directoryInjectionReasons } from './contract';
import { assessDirectoryInjection, type DirectoryInjection } from './index';
import { describeDirectoryInjection } from './messages';
import { directoryInjectionVectors } from './testing/vectors';

type Assessed = Parameters<typeof assessDirectoryInjection>[0];

/** The primary book of a released card with its official injection patches, and the records Workshop keeps for them. */
function installed(coreVersion: string) {
  const { packageId, entries } = buildWorkshopCharacterPoolDlcRelease(coreVersion);
  const patches = new Map(entries.flatMap(entry => entry.type === 'worldbook'
    ? [[Reflect.get(directoryControllerUids, entry.target.entryId) as number, entry.textPatch] as const] : []));
  const book = decodeSourceBookEntries(JSON.parse(readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')));
  return {
    coreVersion, workshopBook: 'linked' as const,
    replacements: entries.map(({ target }) => ({ target, declarations: [{ packageId }] })),
    primary: {
      entries: book.flatMap(({ id, comment, content }) => {
        if (id === undefined || content === undefined) return [];
        const patch = patches.get(id);
        if (!patch) return [{ uid: id, name: comment ?? '', content }];
        const applied = inspectWorkshopTextPatch(patch, { original: { worldbook: { content } }, ownerVersion: coreVersion });
        if (applied.status !== 'applied') throw new Error(applied.status);
        return [{ uid: id, name: comment ?? '', content: applied.edited }];
      }),
      unusableItems: [],
    },
  } satisfies Assessed;
}

function summary(injection: DirectoryInjection | null) {
  if (!injection) return null;
  const { reason, recovery, directories } = injection;
  return { reason, recovery, filtered: Object.entries(directories).flatMap(([kind, { status }]) => status === 'filtered' ? [kind] : []) };
}

describe.each(['5.7.0', '5.7.1'])('assessDirectoryInjection on %s', (version) => {
  const state = installed(version);
  const { entries } = state.primary;

  it.each(directoryInjectionVectors)('explains $name', ({ records, bodies = {}, expected }) => {
    const kept = { all: 10, 'one-controller-missing': 9, none: 0, 'no-book': 0 }[records];
    expect(summary(assessDirectoryInjection({
      ...state,
      workshopBook: records === 'no-book' ? 'missing' : 'linked',
      replacements: state.replacements.slice(0, kept),
      primary: { ...state.primary, entries: entries.map(entry => ({ ...entry, content: bodies[entry.uid]?.(entry.content) ?? entry.content })) },
    }))).toEqual(expected);
  });

  it.each([
    ['a renamed card', { coreVersion: undefined }, { reason: 'card-unrecognized', recovery: null }],
    ['a card without the controllers', { coreVersion: '5.6.0' }, { reason: 'card-unsupported', recovery: null }],
    ['an unlinked Workshop worldbook', { workshopBook: 'unlinked' }, { reason: 'managed-worldbook-unbound', recovery: 'relink', affected: [] }],
    ['ambiguous ownership', { workshopBook: 'ambiguous' }, { reason: 'ownership-ambiguous', recovery: null }],
    ['no primary worldbook', { primary: null }, { reason: 'primary-worldbook-missing', recovery: null }],
    ['a deleted controller', { primary: { entries: entries.filter(({ uid }) => uid !== 93), unusableItems: [] } }, { reason: 'controller-missing', recovery: null }],
    ['an unreadable controller twin', { primary: { entries, unusableItems: [{ id: 93 }] } }, { reason: 'controller-missing', recovery: null }],
  ] satisfies [string, Partial<Assessed>, object][])('filters nothing it cannot verify with %s', (_, change, expected) => {
    expect(assessDirectoryInjection({ ...state, ...change })).toMatchObject({ ...expected, directories: { characters: { status: 'not-injected' } } });
  });

  it.each([
    ['deleted', entries.filter(({ uid }) => uid !== 36), { reason: 'entry-missing' }],
    ['repeated', [...entries, entries.find(({ uid }) => uid === 36)!], { reason: 'entry-repeated' }],
    ['retitled', entries.map(entry => entry.uid === 36 ? { ...entry, name: 'My characters' } : entry), { reason: 'entry-retitled' }],
  ])('keeps the other directories filtered and names only the one that is %s', (_, changed, expected) => {
    expect(assessDirectoryInjection({ ...state, primary: { entries: changed, unusableItems: [] } })).toMatchObject({
      ...expected, recovery: null, affected: [{ uid: 36, title: '玄天界关键人物' }],
      directories: { factions: { status: 'filtered' }, characters: { status: 'unfiltered', ...expected }, immortalCharacters: { status: 'filtered' } },
    });
  });
});

it('needs a read in the primary book to warn about an ambiguous Workshop worldbook', () => {
  const state = installed('5.7.1');
  expect(assessDirectoryInjection({ ...state, workshopBook: 'ambiguous', primary: { entries: [], unusableItems: [] } })).toBeNull();
});

it('reads another package’s record of a controller as no injection record', () => {
  const state = installed('5.7.1');
  const other = state.replacements.map(({ target }) => ({ target, declarations: [{ packageId: 'mod:other' }] }));
  expect(assessDirectoryInjection({ ...state, replacements: other })).toMatchObject({ reason: 'injection-unrecorded', recovery: 'record' });
  expect(state.replacements.every(({ declarations }) => declarations[0]!.packageId === injectionId)).toBe(true);
});

describe('describeDirectoryInjection', () => {
  const affected = [{ uid: 36, title: '玄天界关键人物' }];

  it.each(SUPPORTED_LOCALES.flatMap(locale => directoryInjectionReasons.map(reason => [locale, reason] as const)))(
    'names the directory in %s when %s concerns one', (locale, reason) => {
      const text = describeDirectoryInjection({ reason, affected, recovery: null }, locale)!;
      expect(text.includes(affected[0]!.title)).toBe(/^(?:entry|rows|controller)-/u.test(reason));
    },
  );

  it.each([
    { reason: 'rows-invalid', recovery: null },
    { reason: 'controller-original', recovery: 'restore' },
  ] as const)('adds the way to the configuration page for $reason only on other surfaces', (status) => {
    const here = describeDirectoryInjection({ ...status, affected }, 'en', { onConfigurationPage: true })!;
    const elsewhere = describeDirectoryInjection({ ...status, affected }, 'en')!;
    expect(elsewhere.startsWith(`${here} `)).toBe(true);
  });
});
