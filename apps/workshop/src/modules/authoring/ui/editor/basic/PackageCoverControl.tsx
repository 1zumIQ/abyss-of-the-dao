'use client';

import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { useState } from 'react';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';
import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';
import { ThumbnailImage } from '#workshop/image-components';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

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
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('success');
  const cover = controller.snapshot.value.find(
    (asset) => asset.path === WORKSHOP_COVER_ASSET_PATH,
  ) ?? null;

  const statusMessage = controller.snapshot.message
    ? message && messageTone === 'success'
      ? `${message} ${controller.snapshot.message}`
      : controller.snapshot.message
    : message;

  async function uploadCover(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<void> {
    setMessage(null);
    await controller.structural(async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: initial.draftId,
        expectedRevision,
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
    setMessageTone('success');
    setMessage('封面已更新。');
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
      setMessageTone('success');
      setMessage('显式封面已移除，公开目录将使用回退规则。');
    } catch (error) {
      setMessageTone('error');
      setMessage(presentWorkshopAuthoringFailure(error, '无法移除封面'));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section className="c-basic-cover" aria-labelledby="basic-cover-title">
      <div className="c-basic-cover__head">
        <div className="c-basic-cover__title">
          <h3 id="basic-cover-title">作品封面</h3>
          <WorkshopHelpHint label="作品封面" size="compact">
            <p>用于公开目录卡片，固定为 16:9 居中裁切展示，文件路径为 <code>{WORKSHOP_COVER_ASSET_PATH}</code>。</p>
            <p>没有设置封面时，公开目录会使用第一张作品图片；没有图片时显示作品名称。</p>
          </WorkshopHelpHint>
        </div>
        <FeedbackStatus
          className="w-0 flex-1"
          label="作品封面操作"
          message={statusMessage}
          tone={controller.snapshot.message ? 'error' : messageTone}
        />
      </div>
      <div className={`c-basic-cover__body${cover ? '' : ' c-basic-cover__body--empty'}`}>
        <div className="c-basic-cover__preview">
          {cover ? (
            <ThumbnailImage
              source={{
                url: draftAssetPreviewPath(cover.previewTarget),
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
            <span>尚未设置作品封面</span>
          )}
        </div>
        {cover ? (
          <div className="c-basic-cover__content">
            <div className="c-basic-cover__metadata">
              <code className="c-mono">{WORKSHOP_COVER_ASSET_PATH}</code>
              <span>
                {cover.width} × {cover.height}{' '}
                <span className="c-basic-cover__bytes">· {formatBytes(cover.byteLength)}</span>
              </span>
            </div>
            <Button
              className="c-basic-cover__remove"
              type="button"
              variant="outline"
              size="sm"
              disabled={!editable || removing}
              onClick={() => setRemoveOpen(true)}
            >
              移除
            </Button>
          </div>
        ) : null}
        <div className="c-basic-cover__upload">
          <ImageQuickUpload
            ariaLabel="上传作品封面"
            pickerAriaLabel="选择封面图片"
            disabled={!editable}
            onUpload={uploadCover}
            size="compact"
          />
        </div>
      </div>

      <ConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title="移除作品封面？"
        description="作品封面会被删除；角色肖像、README 与 CSS 中对它的当前引用也会一并清空。公开目录随后使用首图或标题回退。"
        confirmLabel="移除封面"
        destructive
        busy={removing}
        onConfirm={() => void removeCurrentCover()}
      />
    </section>
  );
}
