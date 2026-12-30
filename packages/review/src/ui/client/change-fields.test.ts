import { expect, it } from 'vitest';

import { entryChangeFields } from './change-fields';

const naming = { imageLabels: {}, locale: 'en' } as const;
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const changed = (fields: Extract<Parameters<typeof entryChangeFields>[0], { kind: 'changed' }>['fields']) => (
  entryChangeFields({
    kind: 'changed', entryId, beforeType: 'script', afterType: 'script', beforeIndex: 0, afterIndex: 0, moved: false, fields,
  }, naming).fields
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

it('shows whole image records when only their names or tags changed', () => {
  const image = (theme: string) => [{ assetId: 'asset_a', theme, tags: [] }];
  const change = { kind: 'changed', pointer: '/content/images', before: image('Snow'), after: image('Ice') } as const;
  expect(changed([change])).toEqual([{ ...change, pointer: '/images' }]);
});
