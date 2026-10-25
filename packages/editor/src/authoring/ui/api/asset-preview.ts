'use client';
import type { WorkshopDraftAssetPreviewTargetV1 } from '@daoyuan/editor/authoring/domain';
import { draftPath, encoded } from './request';

export function draftAssetPreviewPath(
  target: WorkshopDraftAssetPreviewTargetV1,
): string {
  return draftPath(
    target.draftId,
    `/assets/${encoded(target.assetId)}/preview/${encoded(target.contentVersion)}`,
  );
}
