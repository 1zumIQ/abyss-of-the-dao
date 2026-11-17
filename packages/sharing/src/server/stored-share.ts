import 'server-only';

import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LEGACY_SHARE_VERSION_KEY, normalizeShareLandingPayload } from '@daoyuan/sharing/domain';
import type { SharePayload } from './share-repository';

/** Resolve a stored short link independently of any direct-link query fields. */
export async function resolveStoredShare(
  stored: SharePayload,
  findCharacter: (version: VersionKey, name: string) => Promise<CharacterRecord | null>,
) {
  const payload = normalizeShareLandingPayload({
    ...stored,
    version: stored.version ?? LEGACY_SHARE_VERSION_KEY,
  });
  if (!payload) return { kind: 'invalid-payload' } as const;

  const character = await findCharacter(payload.version, payload.name);
  if (!character) return { kind: 'character-not-found' } as const;

  return { kind: 'ready', character, payload: { ...payload, name: character.name } } as const;
}
