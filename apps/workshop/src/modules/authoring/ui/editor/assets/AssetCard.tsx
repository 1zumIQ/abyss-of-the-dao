'use client';

import { memo } from 'react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import type { AuthoringIssue } from '../AuthoringIssues';
import { formatBytes } from './asset-files';

export interface AssetCardProps {
  asset: WorkshopAuthoringAssetDescriptorV1;
  selected: boolean;
  editable: boolean;
  busy: boolean;
  issues: readonly AuthoringIssue[];
  onRename: (asset: WorkshopAuthoringAssetDescriptorV1) => void;
  onDelete: (asset: WorkshopAuthoringAssetDescriptorV1) => void;
}

function assetSourceBadge(source: WorkshopAuthoringAssetDescriptorV1['source']): string {
  return source === 'draft_private' ? '草稿新增' : '沿用已发布版本';
}

function AssetCardContent({
  asset,
  selected,
  editable,
  busy,
  issues,
  onRename,
  onDelete,
}: AssetCardProps) {
  const actionDisabled = !editable || busy;
  return (
    <article
      id={`authoring-asset-${asset.assetId}`}
      className={selected ? 'c-assets-card is-selected' : 'c-assets-card'}
      tabIndex={-1}
      aria-describedby={issues.length > 0 ? `asset-issues-${asset.assetId}` : undefined}
    >
      <div className="c-assets-card__preview" style={{ aspectRatio: `${asset.width} / ${asset.height}` }}>
        {/* Authenticated media should bypass Next's server-side image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={draftAssetPreviewPath(asset.previewTarget)}
          alt={asset.label}
          width={asset.width}
          height={asset.height}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      </div>
      <div className="c-assets-card__body">
        <div className="c-assets-card__label-row">
          <strong className="c-assets-card__label" id={`authoring-asset-${asset.assetId}-label`} tabIndex={-1}>{asset.label}</strong>
          <Badge variant="outline">{assetSourceBadge(asset.source)}</Badge>
        </div>
        <code className="c-assets-card__path">{asset.path}</code>
        <p className="c-assets-card__meta">{asset.width} × {asset.height} · {formatBytes(asset.byteLength)} · WebP</p>
      </div>
      <div className="c-assets-card__actions">
        {asset.path === WORKSHOP_COVER_ASSET_PATH ? (
          <span className="c-assets-hint c-assets-card__hint">在“基本信息”中管理封面</span>
        ) : (
          <>
            <Button id={`authoring-asset-${asset.assetId}-rename`} type="button" size="xs" variant="ghost" disabled={actionDisabled} onClick={() => onRename(asset)}>更改路径</Button>
            <Button type="button" size="xs" variant="ghost" className="c-assets-card__action--destructive" disabled={actionDisabled} onClick={() => onDelete(asset)}>删除</Button>
          </>
        )}
      </div>
      {issues.length > 0 ? (
        <ul id={`asset-issues-${asset.assetId}`} className="c-assets-issues">
          {issues.map((issue) => <li key={issue.id}>{issue.message}</li>)}
        </ul>
      ) : null}
    </article>
  );
}

// 布局回流只移动外层包装,卡片本身不应随虚拟条目重渲染。
export const AssetCard = memo(AssetCardContent);
