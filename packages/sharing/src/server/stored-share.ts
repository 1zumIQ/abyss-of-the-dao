import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LEGACY_SHARE_VERSION_KEY, normalizeShareLandingPayload } from '@daoyuan/sharing/domain';
import type { SharePayload } from './share-repository';

/** Resolve a stored short link independently of any direct-link query fields. */
export function resolveStoredShare(
  stored: SharePayload,
  findCharacter: (version: VersionKey, name: string) => Promise<CharacterRecord | null>,
) {
  return runPromise(storedShare(stored, findCharacter));
}

/** `resolveStoredShare` as an Effect, for callers that compose it. */
export function storedShare(
  stored: SharePayload,
  findCharacter: (version: VersionKey, name: string) => Promise<CharacterRecord | null>,
) {
  return Effect.gen(function* () {
    const payload = normalizeShareLandingPayload({
      ...stored,
      version: stored.version ?? LEGACY_SHARE_VERSION_KEY,
    });
    if (!payload) return { kind: 'invalid-payload' } as const;

    const character = yield* portStep(() => findCharacter(payload.version, payload.name));
    if (!character) return { kind: 'character-not-found' } as const;

    return { kind: 'ready', character, payload: { ...payload, name: character.name } } as const;
  });
}
