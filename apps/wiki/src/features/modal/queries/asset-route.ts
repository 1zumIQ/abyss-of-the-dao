import 'server-only';

import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  getModalCharacterAssetRouteData,
  type ModalCharacterAssetRouteData,
} from "./character-asset-projection";

export type ModalCharacterAssetPageParams = {
  version: string;
  name: string;
};

export type ModalCharacterAssetPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; version: VersionKey; data: ModalCharacterAssetRouteData };

export function resolveModalCharacterAssetPage(
  params: ModalCharacterAssetPageParams,
): Promise<ModalCharacterAssetPageResolution> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    if (!version) return { kind: 'not-found' };

    const data = yield* portStep(() => getModalCharacterAssetRouteData(version, params.name));
    if (!data) return { kind: 'not-found' };

    if (data.matchedBy === 'alias' || !isCanonicalRouteName(params.name, data.canonicalName)) {
      return {
        kind: 'redirect',
        href: characterPath(version, data.canonicalName) as import('next').Route,
      };
    }

    return { kind: 'render', version, data };
  }));
}
