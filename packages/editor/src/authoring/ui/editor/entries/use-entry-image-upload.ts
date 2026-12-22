'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { v4 as uuidV4 } from 'uuid';
import { useCallback } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { useDraftAssets } from '../use-draft-assets';

export function useEntryImageUpload(initialAssets: WorkshopAuthoringAssetsReadModelV1) {
  const translateCopy = useTranslations(messages);
  const assetController = useDraftAssets(initialAssets);
  const { attachImage } = assetController;

  const uploadEntryImage = useCallback((
    file: File,
    onProgress: (percentage: number) => void,
    folder = 'assets',
  ): Promise<string> => attachImage({
    file,
    operation: {
      kind: 'create',
      label: translateCopy("entryimageseditor.entryImages"),
      path: `${folder}/image-${uuidV4()}.webp`,
    },
    onProgress,
  }), [attachImage, translateCopy]);

  return { assetController, uploadEntryImage };
}
