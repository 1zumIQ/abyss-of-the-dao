import 'server-only';

import { randomBytes } from 'node:crypto';
import type { EmbedGrantRepository } from './embed-grant-repository';

export const EMBED_GRANT_TTL_SECONDS = 5 * 60;

export async function createEmbedGrant(
  sessionToken: string,
  repository: EmbedGrantRepository,
): Promise<string> {
  const grant = randomBytes(24).toString('base64url');
  const stored = await repository.storeOneTimeGrant(
    grant,
    sessionToken,
    EMBED_GRANT_TTL_SECONDS,
  );
  if (!stored) throw new Error('Embed grant unavailable');
  return grant;
}

export async function redeemEmbedGrant(
  grant: string,
  repository: EmbedGrantRepository,
): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{32,64}$/u.test(grant)) return null;
  const value = await repository.consumeOneTimeGrant(grant);
  return typeof value === 'string' && value.length <= 4096 ? value : null;
}
