import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';
import { findCharacterByName } from '@daoyuan/data/server/catalog';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { characterPrimaryPortraitFor } from '@daoyuan/content/character/domain';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { SharePayload } from '@daoyuan/sharing/server';
import type { OgCard } from './card';
import { createOgResolver } from './resolve';

const createdAt = '2026-06-10T00:00:00.000Z';
const workCard: OgCard = {
  kind: 'work', brand: 'workshop', badge: 'mod', facts: [], title: 'Snow', words: null, publisher: null, picture: null,
};

function resolve(url: string, shares: Record<string, SharePayload> = {}, readCard?: () => OgCard | null) {
  const findCharacter = vi.fn((version: VersionKey, name: string) => findCharacterByName(generatedCatalogSource, version, name));
  const read = vi.fn(() => Effect.succeed(readCard?.() ?? null));
  const resolution = runPromise(createOgResolver({
    readShare: async (id) => shares[id] ?? null,
    findCharacter,
    ...(readCard ? { readCard: read } : {}),
  })(new URL(url, 'https://example.test')));
  return { resolution, findCharacter, read };
}

const direct = (parameters: Record<string, string>) => `/api/og?${new URLSearchParams(parameters)}`;

describe('social image requests', () => {
  it('draws a builtin character without a message by its summary', async () => {
    await expect(resolve(direct({ name: ' 林若悠 ', version: 'v51' })).resolution).resolves.toMatchObject({
      kind: 'card',
      locale: 'en',
      card: { kind: 'character', name: '林若悠', words: { kind: 'summary' }, picture: { src: expect.stringMatching(/\.og\.[a-f0-9]{10}\.jpg$/u) } },
    });
  });

  it('keeps the literal plus of a direct message and shows a passage as an excerpt', async () => {
    await expect(resolve(direct({ name: '林若悠', version: 'v51', message: 'A+B' })).resolution)
      .resolves.toMatchObject({ card: { kind: 'character', words: { kind: 'message', text: 'A+B' } } });
    await expect(resolve(direct({ name: '林若悠', version: 'v51', message: 'A+B', fragment: 'C++ A+B', rev: '1' })).resolution)
      .resolves.toMatchObject({ card: { kind: 'excerpt', message: 'A+B', excerpt: { before: '', selected: 'C++ A+B', after: '' } } });
  });

  it.each([
    [{ name: '林若悠' }, 'missing_version'],
    // What a client that copies the page's markup without decoding it asks for.
    [{ name: '林若悠', 'amp;version': 'v51' }, 'missing_version'],
    [{ name: '林若悠', version: 'latest' }, 'invalid_version'],
    [{ version: 'v51' }, 'missing_name'],
  ])('rejects the incomplete request %o before any read', async (parameters, reason) => {
    const { resolution, findCharacter } = resolve(direct(parameters));

    await expect(resolution).resolves.toEqual({ kind: 'rejected', reason });
    expect(findCharacter).not.toHaveBeenCalled();
  });

  it.each([direct({ name: '不存在的角色', version: 'v51' }), direct({ name: ' ', version: 'v51' }), '/api/ogre'])('finds nothing at %s', async (url) => {
    await expect(resolve(url).resolution).resolves.toEqual({ kind: 'missing' });
  });

  it('reads the stored share over the query, in the language of the URL, then of the sharer', async () => {
    const shares: Record<string, SharePayload> = {
      share12345: { kind: 'character', name: '韩立', version: 'v52', rev: 1, portrait: 'female', message: '推荐', locale: 'zh', createdAt },
    };
    const character = await findCharacterByName(generatedCatalogSource, 'v52', '韩立');
    const female = characterPrimaryPortraitFor(character!, 'female')?.og.url;
    expect(female).not.toBe(characterPrimaryPortraitFor(character!)?.og.url);
    const url = '/api/og?share=share12345&name=林若悠&version=v51&message=other';

    await expect(resolve(url, shares).resolution).resolves.toMatchObject({
      locale: 'zh',
      card: { name: '韩立', words: { text: '推荐' }, picture: { src: female } },
    });
    await expect(resolve(`${url}&lang=en`, shares).resolution).resolves.toMatchObject({ locale: 'en' });
  });

  it.each(['/api/og?expired=1', '/api/og?share=missing123'])('draws the expired card for %s', async (url) => {
    await expect(resolve(url).resolution).resolves.toEqual({ kind: 'card', card: { kind: 'expired' }, locale: 'en' });
  });

  it('asks the subject owner once for a package, linked directly or shared', async () => {
    const subject = { kind: 'package', packageId: 'dlc:daoyuan.snow' } as const;
    const shares: Record<string, SharePayload> = { share12345: { ...subject, message: '推荐', createdAt } };
    const path = resolve('/api/og/workshop/packages/dlc%3Adaoyuan.snow?lang=zh', {}, () => workCard);
    const shared = resolve('/api/og?share=share12345', shares, () => workCard);

    await expect(path.resolution).resolves.toEqual({ kind: 'card', card: workCard, locale: 'zh' });
    expect(path.read).toHaveBeenCalledExactlyOnceWith(subject, 'zh');
    await expect(shared.resolution).resolves.toMatchObject({ kind: 'card', card: workCard });
    expect(shared.read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ...subject, message: '推荐' }), 'en');
  });

  it('has no image of a package that its owner does not show, or that this deployment does not draw', async () => {
    const url = '/api/og/workshop/packages/dlc%3Adaoyuan.snow';

    await expect(resolve(url, {}, () => null).resolution).resolves.toEqual({ kind: 'missing' });
    await expect(resolve(url).resolution).resolves.toEqual({ kind: 'missing' });
  });
});
