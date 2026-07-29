import { describe, expect, it, vi } from 'vitest';
import { fetchDiscordAvatar } from './avatar';

const IDENTITY = {
  id: '123456789012345678',
  avatarHash: 'a_abcdef123456',
};

describe('Discord avatar proxy', () => {
  it('returns a bounded private image response', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': '3',
      },
    })) as unknown as typeof fetch;

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await expect(response.arrayBuffer()).resolves.toHaveProperty('byteLength', 3);
  });

  it('fails closed for invalid or oversized provider responses', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': String(1024 * 1024 + 1),
      },
    })) as unknown as typeof fetch;

    await expect(fetchDiscordAvatar(IDENTITY, fetchImpl)).resolves.toMatchObject({ status: 502 });
  });
});
