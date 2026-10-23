import 'server-only';

import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

const AUTH_AVATAR_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});
const DISCORD_AVATAR_TIMEOUT_MS = 5_000;
const DISCORD_AVATAR_MAX_BYTES = 1024 * 1024;

export type DiscordAvatarIdentity = Readonly<{
  id: string;
  avatarHash: string;
}>;

export async function fetchDiscordAvatar(
  identity: DiscordAvatarIdentity,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const discord = await fetchImpl(
    `https://cdn.discordapp.com/avatars/${encodeURIComponent(identity.id)}/${encodeURIComponent(identity.avatarHash)}.webp?size=128`,
    { cache: 'no-store', signal: AbortSignal.timeout(DISCORD_AVATAR_TIMEOUT_MS) },
  );
  // A missing upstream image is an unavailable avatar, the route's existing
  // 404 answer, rather than a provider failure.
  if (discord.status === 404) {
    await discord.body?.cancel();
    return new Response(null, { status: 404, headers: AUTH_AVATAR_NO_STORE_HEADERS });
  }
  const contentType = discord.headers.get('content-type') ?? '';
  const contentLength = Number(discord.headers.get('content-length') ?? '0');
  if (!discord.ok || !contentType.startsWith('image/') || contentLength > DISCORD_AVATAR_MAX_BYTES) {
    return new Response(null, { status: 502, headers: AUTH_AVATAR_NO_STORE_HEADERS });
  }
  const body = await discord.arrayBuffer();
  if (body.byteLength > DISCORD_AVATAR_MAX_BYTES) {
    return new Response(null, { status: 502, headers: AUTH_AVATAR_NO_STORE_HEADERS });
  }
  return new Response(body, {
    status: 200,
    headers: {
      ...AUTH_AVATAR_NO_STORE_HEADERS,
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
