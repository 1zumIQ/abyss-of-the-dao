'use client';
import { useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { getAssets } from '../api/assets';
import { useDraftSection } from '../state';

/** Shared coordination boundary for draft images. Upload, replacement, rename, and deletion serialize through one section and refresh after writing. */
export function useDraftAssets(initial: WorkshopAuthoringAssetsReadModelV1) {
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getAssets(initial.draftId);
      return { revision: loaded.revision, value: loaded.assets };
    },
    save: async (
      _value: WorkshopAuthoringAssetsReadModelV1['assets'],
      expectedRevision: number,
    ) => ({ revision: expectedRevision, changed: false }),
  }), [initial.draftId]);

  return useDraftSection<WorkshopAuthoringAssetsReadModelV1['assets']>('assets', {
    revision: initial.revision,
    value: initial.assets,
  }, adapter);
}
