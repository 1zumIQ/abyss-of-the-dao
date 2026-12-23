import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import type { SharePayload } from './share-repository';

/**
 * A stored short link's character and landing, independent of any direct-link
 * query fields; null when its version no longer has the character. The
 * landing leaves out what only the record needs: its time and its language.
 */
export function storedShare(
  { createdAt: _createdAt, locale: _locale, ...landing }: SharePayload,
  findCharacter: (version: VersionKey, name: string) => Promise<CharacterRecord | null>,
): Effect.Effect<Readonly<{ character: CharacterRecord; payload: ShareLandingPayload }> | null, unknown> {
  return portStep(() => findCharacter(landing.version, landing.name)).pipe(Effect.map((character) => (
    character && { character, payload: { ...landing, name: character.name } }
  )));
}
