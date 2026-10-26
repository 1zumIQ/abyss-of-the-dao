import { describe, expect, it } from 'vitest';
import { createDiscordPublicAvatarUrl, discordPublicAvatarUrlSchema } from '@daoyuan/schema/discord-avatar';

describe('public Discord avatar', () => {
  it('constructs static and animated-hash URLs and preserves absent avatars', () => {
    expect(createDiscordPublicAvatarUrl('123', 'a_abcdef')).toBe('https://cdn.discordapp.com/avatars/123/a_abcdef.webp?size=128');
    expect(createDiscordPublicAvatarUrl('123', null)).toBeNull();
  });
  it.each([
    'https://cdn.discordapp.com.evil.example/avatars/123/abc.webp?size=128',
    'https://cdn.discordapp.com/avatars/123/abc.webp?size=128&redirect=evil',
    'http://cdn.discordapp.com/avatars/123/abc.webp?size=128',
    'https://cdn.discordapp.com/avatars/../abc.webp?size=128',
  ])('rejects a noncanonical public URL: %s', url => {
    expect(discordPublicAvatarUrlSchema.safeParse(url).success).toBe(false);
  });
});
