import { describe, expect, it, vi } from 'vitest';
import { localizedHref } from '@daoyuan/i18n/routing';
import type { Locale } from '@daoyuan/i18n/core';
import type { ShareRequest } from '@daoyuan/sharing/domain';
import { createShareLink, type ShareSubjectResolver } from './create-share';

const resolveLin: ShareSubjectResolver = async (share) => (
  share.kind === 'character' ? { ...share, name: '林若悠' } : null
);
const wikiLanding = (locale: Locale) => (id: string) => localizedHref(`/share/${id}`, locale);

describe('createShareLink', () => {
  it('keeps the canonical schema, TTL, id retry, and returned short URL', async () => {
    const create = vi
      .fn(async () => false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const ids = ['collision001', 'created00001'];

    await expect(createShareLink({
      kind: 'character',
      name: ' 玉灵宫圣女 ',
      version: 'V49',
      portrait: 'female',
      message: '  这段很关键  ',
      fragment: '  功法/能力：空明幻体  ',
    }, {
      origin: 'https://example.test',
      locale: 'en',
      store: { create },
      createId: () => ids.shift() ?? 'unexpected000',
      now: () => new Date('2026-06-08T00:00:00.000Z'),
      workshopSharesEnabled: async () => false,
      resolveSubject: resolveLin,
      landingPath: wikiLanding('en'),
    })).resolves.toEqual({
      url: 'https://example.test/share/created00001',
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith('created00001', {
      kind: 'character',
      name: '林若悠',
      version: 'v49',
      rev: 2,
      portrait: 'female',
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
      locale: 'en',
      createdAt: '2026-06-08T00:00:00.000Z',
    }, 2_592_000);
  });

  it.each([
    ['en', 'https://example.test/share/created00001'],
    ['zh', 'https://example.test/zh/share/created00001'],
  ] as const)('links a %s sharer to the share in their language and stores it', async (locale, url) => {
    const create = vi.fn(async () => true);

    const result = await createShareLink({ kind: 'character', name: '林若悠', version: 'v51' }, {
      origin: 'https://example.test',
      locale,
      store: { create },
      createId: () => 'created00001',
      workshopSharesEnabled: async () => false,
      resolveSubject: resolveLin,
      landingPath: wikiLanding(locale),
    });

    expect(result.url).toBe(url);
    expect(create).toHaveBeenCalledWith('created00001', expect.objectContaining({ locale }), 2_592_000);
  });

  it('stops after three id collisions', async () => {
    const create = vi.fn(async () => false);

    await expect(createShareLink({ kind: 'character', name: '林若悠', version: 'v51' }, {
      origin: 'https://example.test',
      locale: 'en',
      store: { create },
      createId: () => 'collision001',
      workshopSharesEnabled: async () => false,
      resolveSubject: resolveLin,
      landingPath: wikiLanding('en'),
    })).rejects.toThrow('Unable to create share link');

    expect(create).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a release without an exact version', { kind: 'release', packageId: 'dlc:daoyuan.snow', version: 'latest' }],
    ['a passage of a package', { kind: 'package', packageId: 'dlc:daoyuan.snow', fragment: '一段' }],
    ['a portrait of a Workshop entry', {
      kind: 'wiki-entry', entryKind: 'character', entryId: 'workshop:0198f2a0-0000-7000-8000-000000000001', portrait: 'female',
    }],
    ['an unknown subject', { kind: 'publisher', publisherId: 'x' }],
    ['a subject its owner does not show', { kind: 'package', packageId: 'dlc:daoyuan.snow' }],
  ])('creates no share for %s', async (_case, request) => {
    const create = vi.fn(async () => true);

    await expect(createShareLink(request as unknown as ShareRequest, {
      origin: 'https://example.test',
      locale: 'en',
      store: { create },
      workshopSharesEnabled: async () => true,
      resolveSubject: resolveLin,
      landingPath: wikiLanding('en'),
    })).rejects.toThrow('Share subject not found');

    expect(create).not.toHaveBeenCalled();
  });

  it('checks the current switch on each Workshop write', async () => {
    const create = vi.fn(async () => true);
    const options = {
      origin: 'https://example.test',
      locale: 'zh' as const,
      store: { create },
      createId: () => 'created00001',
      resolveSubject: async (share: Parameters<ShareSubjectResolver>[0]) => share,
      landingPath: (id: string) => localizedHref(`/workshop/share/${id}`, 'zh'),
    };
    const request = { kind: 'package', packageId: 'dlc:daoyuan.snow', message: '推荐' } as const;

    await expect(createShareLink(request, { ...options, workshopSharesEnabled: async () => false })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    await expect(createShareLink(request, { ...options, workshopSharesEnabled: async () => true }))
      .resolves.toEqual({ url: 'https://example.test/workshop/zh/share/created00001' });
  });
});
