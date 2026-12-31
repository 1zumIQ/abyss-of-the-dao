import { expect, it } from 'vitest';

import { entryChangeFields } from './change-fields';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const changed = (
  fields: Extract<Parameters<typeof entryChangeFields>[0], { kind: 'changed' }>['fields'],
  imageLabels: Readonly<Record<string, string>> = {},
) => (
  entryChangeFields({
    kind: 'changed', entryId, beforeType: 'script', afterType: 'script', beforeIndex: 0, afterIndex: 0, moved: false, fields,
  }, { imageLabels, locale: 'en' }).fields
);

it('reads an added object as its fields and keeps one that is empty', () => {
  expect(changed([
    { kind: 'added', pointer: '/content/injection', after: { beautyRankings: true, automaticEncounters: false } },
    { kind: 'added', pointer: '/content/data', after: {} },
  ])).toEqual([
    { kind: 'added', pointer: '/injection/beautyRankings', after: true },
    { kind: 'added', pointer: '/injection/automaticEncounters', after: false },
    { kind: 'added', pointer: '/data', after: {} },
  ]);
});

const image = (assetId: string, theme: string) => ({ assetId, theme, tags: [] });

it.each([
  ['alone', [image('lake', 'Winter')]],
  ['while another image is added', [image('lake', 'Winter'), image('river', 'Summer')]],
])('shows whole image records when a kept image was edited %s', (_when, after) => {
  const change = { kind: 'changed' as const, pointer: '/content/images', before: [image('lake', 'Summer')], after };
  expect(changed([change])).toEqual([{ ...change, pointer: '/images' }]);
});

it('shows whole image records when an image gives way to another with the same label', () => {
  const change = { kind: 'changed' as const, pointer: '/content/images', before: [image('lake', 'Summer')], after: [image('pond', 'Summer')] };
  expect(changed([change], { lake: 'Water', pond: 'Water' })).toEqual([{ ...change, pointer: '/images' }]);
});

it('names images that were only added, removed or reordered', () => {
  const [lake, river] = [image('lake', 'Summer'), image('river', 'Summer')];
  expect(changed([{ kind: 'changed', pointer: '/content/images', before: [lake], after: [river, lake] }]))
    .toEqual([{ kind: 'changed', pointer: '/images', before: ['lake'], after: ['river', 'lake'] }]);
});
