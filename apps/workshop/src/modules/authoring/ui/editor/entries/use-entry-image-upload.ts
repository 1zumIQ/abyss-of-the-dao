'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/entries/messages';


import { v4 as uuidV4 } from 'uuid';
import { useCallback } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';

import { uploadAndAttachImage } from '../../api/image-upload';
import { useDraftAssets } from '../use-draft-assets';

export function useEntryImageUpload(initialAssets: WorkshopAuthoringAssetsReadModelV1) {
  const translateCopy = useTranslations(messages);
  const assetController = useDraftAssets(initialAssets);

  const uploadEntryImage = useCallback(async (
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<string> => {
    const path = `assets/image-${uuidV4()}.webp`;
    let uploadedAssetId = '';
    await assetController.structural('attach_image', async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: initialAssets.draftId,
        expectedRevision,
        operation: { kind: 'create', label: translateCopy("entryimageseditor.entryImages"), path },
        onProgress,
      });
      uploadedAssetId = outcome.attached.assetId;
      return { revision: outcome.attached.revision };
    });
    if (!uploadedAssetId) throw new Error(translate(messages, 'en', "useentryimageupload.theImageWasUploadedButItsAssetIdentifierCould"));
    return uploadedAssetId;
  }, [assetController, initialAssets.draftId, translateCopy]);

  return { assetController, uploadEntryImage };
}
