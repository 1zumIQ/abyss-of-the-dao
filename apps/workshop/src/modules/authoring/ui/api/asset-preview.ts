'use client';

import { draftPath, encoded } from './request';

export function draftAssetPreviewPath(
  draftId: string,
  assetId: string,
): string {
  return draftPath(draftId, `/assets/${encoded(assetId)}/preview`);
}
