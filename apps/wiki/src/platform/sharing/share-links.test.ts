import { describe, expect, it, vi } from 'vitest';
import { workshopEntryUuid } from '@/shared/testing/workshop-datasets';
import { createShareLinkForRequest, resolveWikiShareSubject } from './share-links';

const shown = vi.hoisted(() => vi.fn());
const flag = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn(async () => true));
vi.mock('cloudflare:workers', async (original) => {
  const { env } = await original<{ env: object }>();
  return { env: { ...env, WIKI_FLAGS: { getBooleanValue: flag } } };
});
vi.mock('./share-store', () => ({ defaultShareStore: { create } }));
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

it('checks the switch again before storing a Wiki excerpt', async () => {
  const headers = new Headers({ host: 'wiki.example' });
  const entry = { kind: 'wiki-entry', entryKind: 'lore', entryId: `workshop:${workshopEntryUuid(1)}`, fragment: 'Snow' } as const;
  shown.mockResolvedValue({});
  flag.mockImplementation(async (key: string) => key === 'workshop-personalized-shares');
  await createShareLinkForRequest(entry, headers);
  expect(create).toHaveBeenCalledWith(expect.any(String), expect.objectContaining(entry), expect.any(Number));

  flag.mockResolvedValue(false);
  await expect(createShareLinkForRequest(entry, headers)).rejects.toMatchObject({ _tag: 'WorkshopSharesDisabled' });
  expect(create).toHaveBeenCalledTimes(1);
});

it('shares builtin characters without a Flagship read', async () => {
  flag.mockClear();
  await createShareLinkForRequest(character, new Headers({ host: 'wiki.example' }));
  expect(flag).not.toHaveBeenCalled();
});
