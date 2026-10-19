'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/assets/messages';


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

function assetSourceBadge(source: WorkshopAuthoringAssetDescriptorV1['source'], locale: Locale = DEFAULT_LOCALE): string {
  return source === 'draft_private' ? translate(messages, locale, "assetsourcebadge.addedInDraft") : translate(messages, locale, "assetsourcebadge.fromPublishedVersion");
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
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
          <Badge variant="outline">{assetSourceBadge(asset.source, locale)}</Badge>
        </div>
        <code className="c-assets-card__path">{asset.path}</code>
        <p className="c-assets-card__meta">{asset.width} × {asset.height} · {formatBytes(asset.byteLength)} · WebP</p>
      </div>
      <div className="c-assets-card__actions">
        {asset.path === WORKSHOP_COVER_ASSET_PATH ? (
          <span className="c-assets-hint c-assets-card__hint">{translateCopy("assetcardcontent.manageTheCoverInBasicInformation")}</span>
        ) : (
          <>
            <Button id={`authoring-asset-${asset.assetId}-rename`} type="button" size="xs" variant="ghost" disabled={actionDisabled} onClick={() => onRename(asset)}>{translateCopy("assetcardcontent.changePath")}</Button>
            <Button type="button" size="xs" variant="ghost" className="c-assets-card__action--destructive" disabled={actionDisabled} onClick={() => onDelete(asset)}>{translateCopy("assetcardcontent.delete")}</Button>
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

// Reflow moves only the wrapper; virtual-item updates should not rerender the card.
export const AssetCard = memo(AssetCardContent);
