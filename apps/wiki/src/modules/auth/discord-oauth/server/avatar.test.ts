import { describe, expect, it, vi } from 'vitest';
import { fetchDiscordAvatar } from './avatar';

const IDENTITY = {
  id: '123456789012345678',
  avatarHash: 'a_abcdef123456',
};

describe('Discord avatar proxy', () => {
  it('returns a bounded private image response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': '3',
      },
    }));

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      `https://cdn.discordapp.com/avatars/${IDENTITY.id}/${IDENTITY.avatarHash}.webp?size=128`,
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('rejects an oversized provider response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': String(1024 * 1024 + 1),
      },
    }));

    await expect(fetchDiscordAvatar(IDENTITY, fetchImpl)).resolves.toMatchObject({ status: 502 });
  });
});
