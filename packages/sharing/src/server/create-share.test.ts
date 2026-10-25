import { describe, expect, it, vi } from 'vitest';
import {
  createShareLink,
} from './create-share';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import type { ShareSubjectResolver } from './create-share';

const resolveLin: ShareSubjectResolver = async ({ version }) => {
  const key = normalizeVersionKey(version);
  return key ? { name: '林若悠', version: key } : null;
};

describe('createShareLink', () => {
  it('keeps the canonical schema, TTL, id retry, and returned short URL', async () => {
    const create = vi
      .fn(async () => false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const ids = ['collision001', 'created00001'];

    await expect(createShareLink({
      name: ' 玉灵宫圣女 ',
      version: 'V49',
      portrait: 'female',
      message: '  这段很关键  ',
      fragment: '  功法/能力：空明幻体  ',
    }, {
      origin: 'https://example.test',
      store: { create },
      createId: () => ids.shift() ?? 'unexpected000',
      now: () => new Date('2026-06-08T00:00:00.000Z'),
      resolveSubject: resolveLin,
    })).resolves.toEqual({
      id: 'created00001',
      url: 'https://example.test/share/created00001',
      expiresInSeconds: 2_592_000,
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith('created00001', {
      name: '林若悠',
      version: 'v49',
      rev: 2,
      portrait: 'female',
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
      createdAt: '2026-06-08T00:00:00.000Z',
    }, 2_592_000);
  });

  it('stops after three id collisions', async () => {
    const create = vi.fn(async () => false);

    await expect(createShareLink({ name: '林若悠', version: 'v51' }, {
      origin: 'https://example.test',
      store: { create },
      createId: () => 'collision001',
      resolveSubject: resolveLin,
    })).rejects.toThrow('Unable to create share link');

    expect(create).toHaveBeenCalledTimes(3);
  });
});
