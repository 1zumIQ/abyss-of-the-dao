import { describe, expect, it } from 'vitest';

import {
  wikiEntryEditorResponseSchema,
  wikiPackageEntriesFilterSchema,
  wikiPackageEntriesResponseSchema,
} from './wiki-entries';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39c02';
const entryId = '019b1022-8a8e-7a86-96e8-3d458ac39c03';
const work = {
  packageRecordId,
  packageId: 'dlc:daoyuan.example',
  packageType: 'dlc',
  title: 'Example',
  publisher: null,
  firstPublishedAt: '2026-11-01T00:00:00.000Z',
  latestVersion: '1.0.0',
  releaseCount: 1,
  wikiEntryCount: 1,
  availability: 'available',
  availabilityRevision: 0,
  availabilityUpdatedAt: '2026-11-01T00:00:00.000Z',
  unlistedBy: null,
};
const release = { releaseId, version: '1.0.0', displayName: 'Example' };
const entry = { entryId, kind: 'lore', name: 'Sect', head: null };

describe('Wiki package entries response', () => {
  it('heads the entries with the work as its versions page reads it', () => {
    expect(wikiPackageEntriesResponseSchema.parse({
      schemaVersion: 1,
      data: { package: work, release, entries: [entry] },
    }).data.package).toEqual(work);
  });

  it('rejects the shipped bytes, which named the work only by its package ID', () => {
    // A first-party page projection (schema-evolution.md §2.1): the shape changed in place, so an
    // open page reading the older bytes fails closed and refreshes.
    expect(wikiPackageEntriesResponseSchema.safeParse(JSON.parse(
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.example","withdrawn":false,"release":{"releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39c02","version":"1.0.0","displayName":"Example"},"entries":[{"entryId":"019b1022-8a8e-7a86-96e8-3d458ac39c03","kind":"lore","name":"Sect","head":null}]}}',
    )).success).toBe(false);
  });
});

describe('Wiki entry editor response', () => {
  it('rejects the shipped bytes, which carried no record ID for the way back to the work', () => {
    expect(wikiEntryEditorResponseSchema.safeParse(JSON.parse(
      '{"schemaVersion":1,"data":{"entryId":"019b1022-8a8e-7a86-96e8-3d458ac39c03","packageId":"dlc:daoyuan.example","packageWithdrawn":false,"kind":null,"latestRelease":null,"head":null,"source":null,"public":false,"published":"absent","history":[]}}',
    )).success).toBe(false);
  });
});

describe('Wiki package entries filter', () => {
  it('defaults to every entry and normalizes the search', () => {
    expect(wikiPackageEntriesFilterSchema.parse({})).toEqual({ search: '', kind: 'all', show: 'all' });
    expect(wikiPackageEntriesFilterSchema.parse({ search: ' 云中  子 ', show: 'older-release' }))
      .toEqual({ search: '云中 子', kind: 'all', show: 'older-release' });
    expect(wikiPackageEntriesFilterSchema.safeParse({ kind: 'regex' }).success).toBe(false);
  });
});
