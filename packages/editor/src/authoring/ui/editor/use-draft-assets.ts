'use client';
import { useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getAssets } from '../api/assets';
import { useDraftSection } from '../state';

/** Shared coordination boundary for draft images. Upload, replacement, rename, and deletion serialize through one section and refresh after writing. */
export function useDraftAssets(initial: WorkshopAuthoringAssetsReadModelV1) {
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getAssets(initial.draftId));
      return { revision: loaded.revision, value: loaded.assets };
    })),
    save: (
      _value: WorkshopAuthoringAssetsReadModelV1['assets'],
      expectedRevision: number,
    ) => runPromise(Effect.succeed({ revision: expectedRevision, changed: false })),
  }), [initial.draftId]);

  return useDraftSection<WorkshopAuthoringAssetsReadModelV1['assets']>('assets', {
    revision: initial.revision,
    value: initial.assets,
  }, adapter);
}
