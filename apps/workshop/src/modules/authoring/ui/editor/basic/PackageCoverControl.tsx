'use client';

import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';
import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';
import { ThumbnailImage } from '#workshop/image-components';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import { ConfirmDialog } from '../../components/confirm-dialog';
import { ImageQuickUpload } from '../../components/image-quick-upload';
import {
  deleteCover,
} from '../../api/assets';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useDraftAssets } from '../use-draft-assets';

interface PackageCoverControlProps {
  editable: boolean;
  initial: WorkshopAuthoringAssetsReadModelV1;
}

function formatBytes(byteLength: number): string {
  return new Intl.NumberFormat('zh-CN', {
    style: 'unit',
    unit: 'kilobyte',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(byteLength / 1_024);
}

export function PackageCoverControl({
  editable,
  initial,
}: PackageCoverControlProps) {
  const controller = useDraftAssets(initial);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const cover = controller.snapshot.value.find(
    (asset) => asset.path === WORKSHOP_COVER_ASSET_PATH,
  ) ?? null;

  async function uploadCover(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<void> {
    await controller.structural(async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: initial.draftId,
        expectedRevision,
        purpose: 'cover',
        operation: cover
          ? { kind: 'replace', assetId: cover.assetId }
          : {
              kind: 'create',
              label: 'Package 封面',
              path: WORKSHOP_COVER_ASSET_PATH,
            },
        onProgress,
      });
      return { revision: outcome.attached.revision };
    });
    setMessage('封面已更新。');
    setUploadOpen(false);
  }

  async function removeCurrentCover() {
    if (!cover || removing) return;
    setRemoving(true);
    setMessage(null);
    try {
      await controller.structural(async (expectedRevision) => {
        const result = await deleteCover({
          draftId: initial.draftId,
          assetId: cover.assetId,
          expectedRevision,
        });
        return { revision: result.revision };
      });
      setRemoveOpen(false);
      setMessage('显式封面已移除，公开目录将使用回退规则。');
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '无法移除封面'));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section className="c-basic-cover" aria-labelledby="basic-cover-title">
      <div className="c-basic-cover__head">
        <div className="c-basic-cover__title">
          <h3 id="basic-cover-title">公开封面</h3>
          <WorkshopHelpHint label="公开封面">
            <p>用于公开目录卡片，固定为 16:9 居中裁切展示，路径为 <code>{WORKSHOP_COVER_ASSET_PATH}</code>。</p>
            <p>未设置时回退到稳定排序的第一张图片；完全无图时使用标题。</p>
          </WorkshopHelpHint>
        </div>
        <div className="c-basic-cover__actions">
          <Button
            type="button"
            variant="outline"
            disabled={!editable}
            onClick={() => setUploadOpen(true)}
          >
            {cover ? '替换' : '上传'}
          </Button>
          {cover ? (
            <Button
              type="button"
              variant="outline"
              disabled={!editable || removing}
              onClick={() => setRemoveOpen(true)}
            >
              移除
            </Button>
          ) : null}
        </div>
      </div>
      <div className="c-basic-cover__body">
        <div className="c-basic-cover__preview">
          {cover ? (
            <ThumbnailImage
              source={{
                url: draftAssetPreviewPath(initial.draftId, cover.assetId),
                width: cover.width,
                height: cover.height,
              }}
              alt=""
              fill
              sizes="10rem"
              unoptimized
              fallback={<span>封面加载失败</span>}
            />
          ) : (
            <span>未设置显式封面</span>
          )}
        </div>
        {cover ? (
          <div className="c-basic-cover__metadata">
            <code className="c-mono">{WORKSHOP_COVER_ASSET_PATH}</code>
            <span>
              {cover.width} × {cover.height} · {formatBytes(cover.byteLength)}
            </span>
          </div>
        ) : null}
      </div>
      {message || controller.snapshot.message ? (
        <p className="c-basic-cover__message" role="status">
          {message ?? controller.snapshot.message}
        </p>
      ) : null}

      <WorkshopModal open={uploadOpen} onOpenChange={setUploadOpen}>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>{cover ? '替换公开封面' : '上传公开封面'}</WorkshopModalTitle>
            <WorkshopModalDescription>
              请单独上传封面图片；系统会生成固定路径的 WebP，不从图片库选择。
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            <ImageQuickUpload
              ariaLabel="上传公开封面"
              pickerAriaLabel="选择封面图片"
              disabled={!editable}
              onUpload={uploadCover}
            />
          </WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>

      <ConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title="移除公开封面？"
        description="封面资源会被删除；角色肖像、README 与 CSS 中对它的当前引用也会一并清空。公开目录随后使用首图或标题回退。"
        confirmLabel="移除封面"
        destructive
        busy={removing}
        onConfirm={() => void removeCurrentCover()}
      />
    </section>
  );
}
