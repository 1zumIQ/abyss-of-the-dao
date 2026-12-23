import 'server-only';

import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { ModalCharacterAssetRouteResolution } from '@/features/modal/assets/contracts';
import { resolvePublishedModalCharacterAssetRoute } from './published-asset-route';

export type ModalCharacterAssetPageParams = {
  version: string;
  name: string;
};

export type ModalCharacterAssetPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; version: VersionKey; data: ModalCharacterAssetRouteResolution };

export function resolveModalCharacterAssetPage(
  params: ModalCharacterAssetPageParams,
): Promise<ModalCharacterAssetPageResolution> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    if (!version) return { kind: 'not-found' };

    const data = yield* portStep(() => resolvePublishedModalCharacterAssetRoute(version, params.name));
    if (!data) return { kind: 'not-found' };

    if (!isCanonicalRouteName(params.name, data.canonicalName)) {
      return {
        kind: 'redirect',
        href: characterPath(version, data.canonicalName) as import('next').Route,
      };
    }

    return { kind: 'render', version, data };
  }));
}
