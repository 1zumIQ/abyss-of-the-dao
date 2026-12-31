import * as z from 'zod';

/**
 * Public author avatars deliberately expose the Discord account ID in the URL.
 * Auth issues these URLs; Registry snapshots publish and validate them.
 */
export const discordPublicAvatarUrlSchema = z.string().regex(
  /^https:\/\/cdn\.discordapp\.com\/avatars\/[0-9]{1,32}\/(?:a_)?[a-f0-9]{1,128}\.webp\?size=128$/u,
);

export function createDiscordPublicAvatarUrl(subject: string, avatarHash: string): string;
export function createDiscordPublicAvatarUrl(subject: string, avatarHash: string | null): string | null;
export function createDiscordPublicAvatarUrl(subject: string, avatarHash: string | null): string | null {
  return avatarHash === null ? null : discordPublicAvatarUrlSchema.parse(
    `https://cdn.discordapp.com/avatars/${subject}/${avatarHash}.webp?size=128`,
  );
}
