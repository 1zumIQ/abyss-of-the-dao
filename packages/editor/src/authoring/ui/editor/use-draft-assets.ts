'use client';
import { useCallback, useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getAssets } from '../api/assets';
import { uploadAndAttachImage } from '../api/image-upload';
import { useDraftCoordinator, useDraftSection } from '../state';
import { assetReferenceSectionIds } from './asset-reference-sections';

/** Shared coordination boundary for draft images. Upload, replacement, rename, and deletion serialize through one section and refresh after writing. */
export function useDraftAssets(initial: WorkshopAuthoringAssetsReadModelV1) {
  const coordinator = useDraftCoordinator();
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

  const controller = useDraftSection<WorkshopAuthoringAssetsReadModelV1['assets']>('assets', {
    revision: initial.revision,
    value: initial.assets,
  }, adapter);
  const { structural } = controller;

  /** Uploads an image and attaches it to the Draft; resolves to its asset ID. */
  const attachImage = useCallback((
    input: Pick<Parameters<typeof uploadAndAttachImage>[0], 'file' | 'operation' | 'onProgress'>,
  ): Promise<string> => runPromise(Effect.gen(function* () {
    let assetId = '';
    yield* awaitPort(structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
      const { attached } = yield* awaitPort(uploadAndAttachImage({
        ...input, draftId: initial.draftId, expectedRevision,
      }));
      ({ assetId } = attached);
      return { revision: attached.revision };
    }))));
    return assetId;
  })), [initial.draftId, structural]);

  /** Renames or deletes an image, then reloads every mounted section whose references it rewrote. */
  const changeImage = useCallback((
    operation: 'rename_draft_asset' | 'delete_draft_asset' | 'delete_draft_cover',
    mutate: Parameters<typeof structural>[1],
  ) => structural(operation, mutate, assetReferenceSectionIds(coordinator.getSnapshot())), [coordinator, structural]);

  return useMemo(() => ({ ...controller, attachImage, changeImage }), [attachImage, changeImage, controller]);
}
