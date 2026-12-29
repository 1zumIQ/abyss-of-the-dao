import { describe, expect, it, vi } from 'vitest';
import { workshopEntryUuid } from '@/shared/testing/workshop-datasets';
import { resolveWikiShareSubject } from './share-links';

const shown = vi.hoisted(() => vi.fn());
vi.mock('./workshop-entry', () => ({ findShownWorkshopSubject: shown }));

const character = { kind: 'character', name: '林若悠', version: 'v51', rev: 1 } as const;

describe('resolveWikiShareSubject', () => {
  it('names a builtin character as its version does', async () => {
    await expect(resolveWikiShareSubject(character)).resolves.toEqual(character);
    await expect(resolveWikiShareSubject({ ...character, name: '不存在的角色' })).resolves.toBeNull();
  });

  it('shares only a Workshop entry the Wiki shows, and no package', async () => {
    const entry = { kind: 'wiki-entry', entryKind: 'lore', entryId: `workshop:${workshopEntryUuid(1)}` } as const;
    shown.mockResolvedValueOnce({}).mockResolvedValueOnce(null);

    await expect(resolveWikiShareSubject(entry)).resolves.toEqual(entry);
    await expect(resolveWikiShareSubject(entry)).resolves.toBeNull();
    await expect(resolveWikiShareSubject({ kind: 'package', packageId: 'dlc:daoyuan.snow' })).resolves.toBeNull();
  });
});
