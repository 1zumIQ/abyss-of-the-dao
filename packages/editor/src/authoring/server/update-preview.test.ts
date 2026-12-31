import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import { createValidTrustedCatalog } from '@daoyuan/domain/submission/testing/validation-fixtures';
import {
  WORKSHOP_OVERLAP_POINTERS,
  WORKSHOP_UPDATE_OVERLAP_LIMIT,
  workshopDraftUpdatePreviewSchema,
} from '@daoyuan/editor/authoring/domain';
import { freezeWorkshopValidationCatalog } from '@daoyuan/validation/server/catalog';
import type { ValidationReplacementOriginalReader } from '@daoyuan/validation/server/replacement-originals';
import * as Effect from 'effect/Effect';

import { comparedDraft, entryId as id, entryIds, lore, otherAuthor, owner, type FixtureEntries } from './__fixtures__/compared-draft';
import { readDraftUpdatePreview } from './update-preview';

const mocks = vi.hoisted(() => ({ source: vi.fn(), baseline: vi.fn() }));
vi.mock('./current-draft-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('./current-draft-source')>(),
  readCurrentDraftSource: () => Effect.sync(mocks.source),
}));
vi.mock('@daoyuan/validation/server/release-baseline', () => ({
  readReleaseDiffBaseline: () => Effect.sync(mocks.baseline),
}));

const snow = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
const catalogData = createValidTrustedCatalog();
const [card] = catalogData.cardManifests;
const [core] = card!.components;
const trustedCatalog = freezeWorkshopValidationCatalog(trustedCatalogSnapshotCodec.decode({
  schemaVersion: trustedCatalogSnapshotCodec.schemaVersion,
  data: {
    ...catalogData,
    cardManifests: [{
      ...card, components: [{ ...core, entries: [...core!.entries, { entryId: snow.entryId, kind: 'worldbook', defaultEnabled: true }] }],
    }],
  },
}).data);

const replacement = (text: string, target = snow) => ({
  type: 'worldbook', operation: 'replace', target, patch: [{ op: 'replace', path: '/worldbook/content', value: text }],
});
const off = { enabled: false };
const { text, keys } = WORKSHOP_OVERLAP_POINTERS;

function arrange(saved: FixtureEntries, published: FixtureEntries | null) {
  const { source, baseline } = comparedDraft(saved, published);
  mocks.source.mockReset().mockReturnValue(source);
  mocks.baseline.mockReset().mockImplementation(baseline);
  const catalog = { readCurrent: vi.fn(async () => trustedCatalog) };
  // The built-in entry that replacements edit: its keys stay, and its text is what each edit sets.
  const readOriginal = vi.fn<ValidationReplacementOriginalReader>(async ({ ownerVersion }) => ({
    kind: 'worldbook', ownerVersion, content: lore(900, 'Built-in snow', { keys: ['snow', 'winter'] }).content,
  }));
  return {
    source,
    catalog,
    readOriginal,
    async read(actor = owner) {
      const open = await readDraftUpdatePreview({} as WorkshopDatabaseTransaction, actor, source.draftId, {
        catalog, createOriginalReader: () => readOriginal, resolve: () => ({ read: vi.fn() }),
      });
      return open && workshopDraftUpdatePreviewSchema.parse(await open());
    },
  };
}

describe('the switches of a draft that turns 62 published entries off', () => {
  const ids = entryIds(0, 62);
  const entries = (fields: object) => Object.fromEntries(ids.map((entryId, index) => [entryId, lore(index, `Lore ${index}`, fields)]));

  it('are off on a new install, on after an update and off for a player who turned them off', async () => {
    const preview = await arrange(entries(off), entries({})).read();

    expect(preview).toMatchObject({
      revision: 3, version: '1.1.0', baselineVersion: '1.0.0', additions: 62,
      enabled: { newInstall: 0, update: { publishedDefaults: 62, allOff: 0, unreadable: 0 } },
    });
    expect(preview!.entries).toEqual(ids.map((entryId, index) => ({
      entryId, type: 'worldbook', label: `Lore ${index}`, outcome: 'stays-on', publishedDefault: true, draftDefault: false,
    })));
  });
});

describe('the outcome of an update', () => {
  it('lists what stays on, stays off, goes and comes, and leaves out unchanged entries', async () => {
    const { read } = arrange({
      [id(1)]: lore(1, 'New'), [id(2)]: lore(2, 'Turned on'), [id(3)]: lore(3, 'Turned off', off), [id(5)]: lore(5, 'Same'),
    }, {
      [id(2)]: lore(2, 'Turned on', off), [id(3)]: lore(3, 'Turned off'), [id(4)]: lore(4, 'Gone'), [id(5)]: lore(5, 'Same'),
    });

    await expect(read()).resolves.toMatchObject({
      additions: 4,
      enabled: { newInstall: 3, update: { publishedDefaults: 3, allOff: 1, unreadable: 3 } },
      entries: [
        { entryId: id(3), outcome: 'stays-on', publishedDefault: true, draftDefault: false },
        { entryId: id(2), outcome: 'stays-off', publishedDefault: false, draftDefault: true },
        { entryId: id(4), outcome: 'removed', publishedDefault: true, draftDefault: null },
        { entryId: id(1), outcome: 'added', publishedDefault: null, draftDefault: true },
      ],
    });
  });

  it('has nothing to carry before the first release', async () => {
    const { read } = arrange({ [id(1)]: lore(1, 'Snow'), [id(2)]: replacement('Snow') }, null);

    await expect(read()).resolves.toMatchObject({
      baselineVersion: null, additions: 1, enabled: { newInstall: 1, update: null }, entries: [], overlaps: [], unchecked: [],
    });
  });

  it('is hidden from other authors', async () => {
    await expect(arrange({ [id(1)]: lore(1, 'Snow') }, null).read(otherAuthor)).resolves.toBeNull();
  });
});

describe('overlaps between kept additions and replacements', () => {
  it('name the matching fields and keys of each pair, at the exact owner version', async () => {
    const published = {
      [id(1)]: lore(1, 'Edited snow', { keys: ['snow', 'frost'] }), [id(2)]: lore(2, 'Other', { keys: ['winter', 'snow'] }),
      [id(3)]: lore(3, 'Edited snow'), [id(4)]: lore(4, 'Built-in snow', { keys: ['Snow'] }),
    };
    const { read, readOriginal } = arrange({
      ...published, [id(5)]: lore(5, 'Edited snow'), [id(6)]: replacement('Edited snow'),
    }, published);
    const pair = { replacementId: id(6), replacementLabel: 'Lore 900', target: snow };

    await expect(read()).resolves.toMatchObject({
      owners: [{ ownerId: 'daoyuan.core', version: '5.2.0' }],
      overlaps: [
        { ...pair, entryId: id(1), label: 'Lore 1', fields: [text, keys], sharedKeys: ['snow'] },
        { ...pair, entryId: id(3), fields: [text], sharedKeys: [] },
        { ...pair, entryId: id(2), fields: [keys], sharedKeys: ['winter', 'snow'] },
      ],
      overlapsTruncated: false,
      unchecked: [],
    });
    expect(readOriginal).toHaveBeenCalledExactlyOnceWith({ target: snow, ownerVersion: '5.2.0' });
  });

  it('report every replacement whose content is unknown', async () => {
    const published = { [id(1)]: lore(1, 'Edited snow') };
    const { read, readOriginal } = arrange({
      ...published,
      [id(2)]: replacement('Edited snow'),
      [id(3)]: replacement('Edited snow', { packageId: `mod:pub_v1_${'b'.repeat(32)}.frost`, entryId: id(9) }),
    }, published);
    readOriginal.mockResolvedValue({ unavailable: 'withdrawn' });

    await expect(read()).resolves.toMatchObject({
      overlaps: [],
      unchecked: [
        { entryId: id(2), target: snow, reasons: [{ code: 'replacement_original_unavailable' }] },
        { entryId: id(3), reasons: [{ code: 'replacement_owner_dependency_missing' }] },
      ],
    });
  });

  it('stop at the limit, with identical texts first', async () => {
    const count = WORKSHOP_UPDATE_OVERLAP_LIMIT + 1;
    const published = Object.fromEntries(entryIds(0, count).map((entryId, index) => (
      [entryId, lore(index, index === count - 1 ? 'Edited snow' : `Lore ${index}`, { keys: ['snow'] })]
    )));
    const preview = await arrange({ ...published, [id(count)]: replacement('Edited snow') }, published).read();

    expect(preview).toMatchObject({ overlapsTruncated: true });
    expect(preview!.overlaps).toHaveLength(WORKSHOP_UPDATE_OVERLAP_LIMIT);
    expect(preview!.overlaps[0]).toMatchObject({ entryId: id(count - 1), fields: [text, keys] });
  });

  it('read no catalog or original when no kept entry can meet a replacement', async () => {
    const { read, catalog, readOriginal } = arrange({ [id(1)]: lore(1, 'Snow'), [id(2)]: replacement('Snow') }, { [id(3)]: lore(3, 'Snow') });

    await expect(read()).resolves.toMatchObject({ overlaps: [], unchecked: [] });
    expect(catalog.readCurrent).not.toHaveBeenCalled();
    expect(readOriginal).not.toHaveBeenCalled();
  });
});
