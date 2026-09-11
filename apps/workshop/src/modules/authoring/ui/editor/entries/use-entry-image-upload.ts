'use client';

import { v4 as uuidV4 } from 'uuid';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';

import { uploadAndAttachImage } from '../../api/image-upload';
import { useDraftAssets } from '../use-draft-assets';

export function useEntryImageUpload(initialAssets: WorkshopAuthoringAssetsReadModelV1) {
  const assetController = useDraftAssets(initialAssets);

  async function uploadEntryImage(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<string> {
    const path = `assets/image-${uuidV4()}.webp`;
    let uploadedAssetId = '';
    await assetController.structural(async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: initialAssets.draftId,
        expectedRevision,
        operation: { kind: 'create', label: '条目图片', path },
        onProgress,
      });
      uploadedAssetId = outcome.attached.assetId;
      return { revision: outcome.attached.revision };
    });
    if (!uploadedAssetId) throw new Error('图片已上传，但无法读取资源标识');
    return uploadedAssetId;
  }

  return { assetController, uploadEntryImage };
}
