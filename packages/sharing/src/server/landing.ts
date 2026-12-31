import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import {
  characterOgImagePath,
  normalizeShareId,
  normalizeShareLandingPayload,
  shareQueryPayload,
  storedShareOgImagePath,
  type CharacterShare,
  type ShareLandingPayload,
  type WikiEntryShare,
} from '@daoyuan/sharing/domain';
import type { ShareReader } from './share-repository';

/** What a Wiki landing page needs of a share; the page owns its own copy, in its own language. */
export type ShareLandingResult =
  | Readonly<{ kind: 'ready'; shareLanding: CharacterShare; description: string; ogImagePath: string }>
  /** A Workshop entry, whose page the Wiki composes from its own current read. */
  | Readonly<{ kind: 'entry'; shareLanding: WikiEntryShare; ogImagePath: string }>
  | Readonly<{ kind: 'expired'; ogImagePath: string }>
  | Readonly<{ kind: 'invalid' }>;

/** What share landings read: the stored shares and the shared characters. */
export type ShareLandingSources = Readonly<{
  store: ShareReader;
  catalog: Readonly<{
    findDatasetCharacterByName(version: VersionKey, name: string): Promise<CharacterRecord | null>;
    getCharacterTermSummary(version: VersionKey, character: CharacterRecord): Promise<string>;
  }>;
}>;

/** Resolves short and direct share links into their landing page. */
export function createShareLandingResolver({ store, catalog }: ShareLandingSources) {
  const characterLanding = Effect.fn('sharing.landing.character')(function* (
    payload: ShareLandingPayload,
    ogImagePath: (landing: ShareLandingPayload) => string,
  ): Effect.fn.Return<ShareLandingResult, unknown> {
    const character = yield* portStep(() => catalog.findDatasetCharacterByName(payload.version, payload.name));
    if (!character) return { kind: 'invalid' };
    const shareLanding = { kind: 'character', ...payload, name: character.name } as const;
    const description = yield* portStep(() => catalog.getCharacterTermSummary(payload.version, character));
    return { kind: 'ready', shareLanding, description, ogImagePath: ogImagePath(shareLanding) };
  });

  function resolveShortShareLanding(shareIdValue: unknown): Promise<ShareLandingResult> {
    return runPromise(Effect.gen(function* (): Effect.fn.Return<ShareLandingResult, unknown> {
      const shareId = normalizeShareId(shareIdValue);
      if (!shareId) return { kind: 'invalid' };
      const stored = yield* portStep(() => store.get(shareId));
      if (!stored) return { kind: 'expired', ogImagePath: storedShareOgImagePath(null) };

      const ogImagePath = storedShareOgImagePath(shareId);
      // The landing leaves out what only the record needs: its time and its language.
      const { createdAt: _createdAt, locale: _locale, ...share } = stored;
      if (share.kind === 'wiki-entry') return { kind: 'entry', shareLanding: share, ogImagePath };
      if (share.kind !== 'character') return { kind: 'invalid' };
      return yield* characterLanding(share, () => ogImagePath);
    }));
  }

  function resolveDirectShareLanding(searchParams: URLSearchParams): Promise<ShareLandingResult> {
    const payload = normalizeShareLandingPayload(shareQueryPayload(searchParams));
    return payload ? runPromise(characterLanding(payload, characterOgImagePath)) : Promise.resolve({ kind: 'invalid' });
  }

  return Object.freeze({ resolveShortShareLanding, resolveDirectShareLanding });
}
