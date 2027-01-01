'use client';
import { useCallback, useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getAssets } from '../api/assets';
import { uploadAndAttachImage } from '../api/image-upload';
import { useDraftSection } from '../state';
import { assetReferenceSectionIds } from './asset-reference-sections';

type ImageAttachment = Pick<Parameters<typeof uploadAndAttachImage>[0], 'file' | 'operation' | 'onProgress'>;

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

  const controller = useDraftSection<WorkshopAuthoringAssetsReadModelV1['assets']>('assets', {
    revision: initial.revision,
    value: initial.assets,
  }, adapter);
  const { structural } = controller;

  /** Resolve each path as its turn arrives, after all earlier attachments have committed. Returns the asset IDs in file order. */
  const attachImages = useCallback((
    files: readonly File[],
    prepare: (file: File, index: number) => Omit<ImageAttachment, 'file'>,
  ): Promise<readonly string[]> => runPromise(Effect.gen(function* () {
    const assetIds: string[] = [];
    const writes = files.map((file, index) => (expectedRevision: number) => runPromise(Effect.gen(function* () {
      const { attached } = yield* awaitPort(uploadAndAttachImage({
        ...prepare(file, index), file, draftId: initial.draftId, expectedRevision,
      }));
      assetIds.push(attached.assetId);
      return attached;
    })));
    yield* awaitPort(structural('attach_image', writes));
    return assetIds;
  })), [initial.draftId, structural]);

  const attachImage = useCallback((input: ImageAttachment): Promise<string> => runPromise(
    awaitPort(attachImages([input.file], () => input)).pipe(Effect.map(([assetId]) => assetId!)),
  ), [attachImages]);

  /** Renames or deletes an image, then reloads every mounted section whose references it rewrote. */
  const changeImage = useCallback((
    operation: 'rename_draft_asset' | 'delete_draft_asset' | 'delete_draft_cover',
    mutate: Parameters<typeof structural>[1],
  ) => structural(operation, mutate, assetReferenceSectionIds), [structural]);

  return useMemo(() => ({ ...controller, attachImage, attachImages, changeImage }), [attachImage, attachImages, changeImage, controller]);
}
