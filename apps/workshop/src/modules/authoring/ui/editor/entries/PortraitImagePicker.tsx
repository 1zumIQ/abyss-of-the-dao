'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import { useState } from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';

import { draftAssetPreviewPath } from '../../api';

import './entries.css';

export interface PortraitImagePickerProps {
  ariaLabel: string;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  disabled: boolean;
  draftId: string;
  id: string;
  labelledBy?: string;
  onChange: (assetId: string | null) => void;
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
            {value ? <>未知资源 <code className="c-mono">{value}</code></> : '不设置'}
          </span>
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>选择图片资源</DialogTitle>
          <DialogDescription className="c-ed-dialog__description">
            只列出当前草稿的图片资源；URL 与内容哈希由平台管理。
          </DialogDescription>
          <div className="c-entries-picker__grid" role="listbox" aria-label="草稿图片资源">
            <button
              type="button"
              role="option"
              aria-selected={value === null}
              className="c-entries-picker__option c-entries-picker__option--clear"
              onClick={() => choose(null)}
            >
              <span className="c-entries-picker__option-empty">不设置</span>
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
          {assets.length === 0 ? (
            <p className="c-entries-picker__none">草稿还没有图片资源，请先在「样式与资源」分区上传。</p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
