import 'server-only';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { contentLengthExceedsLimit, readBoundedRequestBody } from '@daoyuan/http/request-body';

import { exchangeWithDiscord } from './discord';

const DISCORD_AVATAR_TIMEOUT_MS = 5_000;
const DISCORD_AVATAR_MAX_BYTES = 1024 * 1024;

export type DiscordAvatarIdentity = Readonly<{
  id: string;
  avatarHash: string;
}>;

/** Proxies Discord avatars with the deployment's no-store headers. */
export function createDiscordAvatarProxy(noStoreHeaders: Readonly<Record<string, string>>, runner?: EffectRunner) {
  async function fetchDiscordAvatar(
    identity: DiscordAvatarIdentity,
    fetchImpl: typeof fetch = fetch,
  ): Promise<Response> {
    return exchangeWithDiscord(
      'avatar',
      fetchImpl,
      `https://cdn.discordapp.com/avatars/${encodeURIComponent(identity.id)}/${encodeURIComponent(identity.avatarHash)}.webp?size=128`,
      { cache: 'no-store' },
      async (discord) => {
        // A missing upstream image is an unavailable avatar, the route's existing
        // 404 answer, rather than a provider failure.
        if (discord.status === 404) {
          await discord.body?.cancel();
          return new Response(null, { status: 404, headers: noStoreHeaders });
        }
        const contentType = discord.headers.get('content-type') ?? '';
        if (
          !discord.ok
          || !contentType.startsWith('image/')
          || contentLengthExceedsLimit(discord.headers.get('content-length'), DISCORD_AVATAR_MAX_BYTES)
        ) {
          await discord.body?.cancel();
          return new Response(null, { status: 502, headers: noStoreHeaders });
        }
        // The length header is optional, so the read itself enforces the limit.
        const body = await readBoundedRequestBody(discord, DISCORD_AVATAR_MAX_BYTES);
        if (body === null || body === 'too-large') {
          return new Response(null, { status: 502, headers: noStoreHeaders });
        }
        return new Response(body, {
          status: 200,
          headers: {
            ...noStoreHeaders,
            'Content-Type': contentType,
            'X-Content-Type-Options': 'nosniff',
          },
        });
      },
      { timeoutMs: DISCORD_AVATAR_TIMEOUT_MS, runner },
    );
  }

  return fetchDiscordAvatar;
}
