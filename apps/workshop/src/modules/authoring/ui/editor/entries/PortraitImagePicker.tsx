'use client';

import { useState } from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui';

import { draftAssetPreviewPath } from '../../api';
import { PortraitQuickUpload } from './PortraitQuickUpload';

import './entries.css';

export interface PortraitImagePickerProps {
  ariaLabel: string;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  disabled: boolean;
  draftId: string;
  id: string;
  labelledBy?: string;
  onChange: (assetId: string | null) => void;
  onQuickUpload?: (
    file: File,
    path: string,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  value: string | null;
}

/**
 * 草稿图片资源的缩略图网格选择器:当前选中显示缩略图 + 名称,
 * 点击弹出网格,点选即确认。预览图走带鉴权的 draft asset preview URL。
 */
export function PortraitImagePicker({
  ariaLabel,
  assets,
  disabled,
  draftId,
  id,
  labelledBy,
  onChange,
  onQuickUpload,
  value,
}: PortraitImagePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = value ? assets.find((asset) => asset.assetId === value) ?? null : null;

  const choose = (assetId: string | null) => {
    onChange(assetId);
    setOpen(false);
  };

  return (
    <div className="c-entries-picker">
      <button
        type="button"
        id={id}
        className="c-entries-picker__current"
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-labelledby={labelledBy}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {selected ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- 预览路由需要浏览器携带鉴权 cookie,next/image 优化器无法转发。 */}
            <img
              className="c-entries-picker__thumb"
              src={draftAssetPreviewPath(draftId, selected.assetId)}
              alt=""
              loading="lazy"
            />
            <span className="c-entries-picker__name">{selected.label}</span>
          </>
        ) : (
          <span className="c-entries-picker__empty">
            {value ? <>找不到这张图片 <code className="c-mono">{value}</code></> : '选择图片'}
          </span>
        )}
      </button>
      <WorkshopModal open={open} onOpenChange={setOpen}>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>选择图片</WorkshopModalTitle>
            <WorkshopModalDescription>
              上传新图片，或从草稿图片库中选择。
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            {onQuickUpload ? (
              <PortraitQuickUpload
                disabled={disabled}
                onUpload={onQuickUpload}
                onUploaded={choose}
              />
            ) : null}
            <div className="c-entries-picker__library-head">
              <strong>草稿图片库</strong>
              <span>{assets.length} 张</span>
            </div>
            <div className="c-entries-picker__grid" role="listbox" aria-label="已上传的图片">
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                className="c-entries-picker__option c-entries-picker__option--clear"
                onClick={() => choose(null)}
              >
                <span className="c-entries-picker__option-empty">不使用图片</span>
              </button>
              {assets.map((asset) => (
                <button
                  key={asset.assetId}
                  type="button"
                  role="option"
                  aria-selected={value === asset.assetId}
                  className="c-entries-picker__option"
                  onClick={() => choose(asset.assetId)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- 预览路由需要浏览器携带鉴权 cookie,next/image 优化器无法转发。 */}
                  <img
                    className="c-entries-picker__option-thumb"
                    src={draftAssetPreviewPath(draftId, asset.assetId)}
                    alt=""
                    loading="lazy"
                  />
                  <span className="c-entries-picker__option-name">{asset.label}</span>
                  <span className="c-entries-picker__option-path c-mono">{asset.path}</span>
                </button>
              ))}
            </div>
          </WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>
    </div>
  );
}
