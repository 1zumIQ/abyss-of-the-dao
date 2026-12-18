'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { v4 as uuidV4 } from 'uuid';
import { useCallback } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { uploadAndAttachImage } from '../../api/image-upload';
import { useDraftAssets } from '../use-draft-assets';

export function useEntryImageUpload(initialAssets: WorkshopAuthoringAssetsReadModelV1) {
  const translateCopy = useTranslations(messages);
  const assetController = useDraftAssets(initialAssets);

  const uploadEntryImage = useCallback((
    file: File,
    onProgress: (percentage: number) => void,
    folder = 'assets',
  ): Promise<string> => runPromise(Effect.gen(function* () {
    const path = `${folder}/image-${uuidV4()}.webp`;
    let uploadedAssetId = '';
    yield* awaitPort(assetController.structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
      const outcome = yield* awaitPort(uploadAndAttachImage({
        file,
        draftId: initialAssets.draftId,
        expectedRevision,
        operation: { kind: 'create', label: translateCopy("entryimageseditor.entryImages"), path },
        onProgress,
      }));
      uploadedAssetId = outcome.attached.assetId;
      return { revision: outcome.attached.revision };
    }))));
    if (!uploadedAssetId) throw new Error(translate(messages, 'en', "useentryimageupload.theImageWasUploadedButItsAssetIdentifierCould"));
    return uploadedAssetId;
  })), [assetController, initialAssets.draftId, translateCopy]);

  return { assetController, uploadEntryImage };
}
