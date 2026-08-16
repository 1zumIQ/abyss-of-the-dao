import { Badge } from '@daoyuan/ui/badge';
import { ThumbnailImage } from '#workshop/image-components';

import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardStageV1,
} from '@/modules/authoring/domain';
import { CopyTextButton } from '@/modules/authoring/ui/components/CopyTextButton';
import { draftAssetPreviewPath } from '@/modules/authoring/ui/api/asset-preview';

import { DashboardPackageActions } from './DashboardPackageActions';
import {
  DashboardStatusProgress,
  DASHBOARD_STAGE_COPY,
} from './DashboardStatusProgress';
import { formatAbsoluteTime, formatRelativeTime } from './format';

function stageBadgeVariant(stage: WorkshopAuthoringDashboardStageV1) {
  if (stage === 'rejected' || stage === 'publish_failed') return 'destructive' as const;
  if (stage === 'published') return 'default' as const;
  if (stage === 'removed') return 'secondary' as const;
  return 'outline' as const;
}

function packageCoverInitial(item: WorkshopAuthoringDashboardPackageV1): string {
  return Array.from((item.displayName || item.slug).trim())[0] ?? '作';
}

function DashboardPackageThumbnail({
  item,
}: Readonly<{ item: WorkshopAuthoringDashboardPackageV1 }>) {
  const fallback = <span>{packageCoverInitial(item)}</span>;
  if (!item.thumbnailPreview) return fallback;
  return (
    <ThumbnailImage
      className="c-dashboard-row__cover-image"
      source={{
        url: draftAssetPreviewPath(
          item.thumbnailPreview.draftId,
          item.thumbnailPreview.assetId,
        ),
      }}
      alt=""
      fill
      sizes="7rem"
      unoptimized
      fallback={fallback}
    />
  );
}

export interface DashboardPackageRowProps {
  item: WorkshopAuthoringDashboardPackageV1;
}

export function DashboardPackageRow({ item }: DashboardPackageRowProps) {
  return (
    <div
      className={item.stage === 'rejected'
        ? 'c-dashboard-row c-dashboard-row--rejected'
        : 'c-dashboard-row'}
    >
      <div className="c-dashboard-row__work">
        <div
          className="c-dashboard-row__cover"
          data-package-type={item.packageType}
          aria-hidden="true"
        >
          <DashboardPackageThumbnail item={item} />
        </div>
        <div className="c-dashboard-row__main">
          <div className="c-dashboard-row__title">
            <Badge
              className="c-dashboard-tag"
              data-package-type={item.packageType}
              variant={item.packageType === 'dlc' ? 'default' : 'secondary'}
            >
              {item.packageType === 'dlc' ? '官方 DLC' : 'MOD'}
            </Badge>
            <h3 className="c-dashboard-row__name" title={item.displayName || item.slug}>
              {item.displayName || item.slug}
            </h3>
            <span className="c-dashboard-row__stage-meta">
              <Badge
                className="c-dashboard-tag"
                data-stage={item.stage}
                variant={stageBadgeVariant(item.stage)}
              >
                {DASHBOARD_STAGE_COPY[item.stage]}
              </Badge>
              <Badge
                className="c-dashboard-tag c-dashboard-row__version"
                data-kind="version"
                variant="outline"
              >
                {item.version ? `v${item.version}` : '版本未定'}
              </Badge>
            </span>
            {item.isReadOnly ? (
              <Badge className="c-dashboard-tag" data-kind="read-only" variant="outline">
                只读
              </Badge>
            ) : null}
          </div>
          <p className="c-dashboard-row__id">
            <code className="c-mono c-truncate" title={item.packageId}>
              {item.packageId}
            </code>
            <CopyTextButton
              className="c-dashboard-row__copy"
              label="复制作品 ID"
              variant="ghost"
              value={item.packageId}
            />
          </p>
        </div>
      </div>
      <div className="c-dashboard-row__pipeline">
        <DashboardStatusProgress stage={item.stage} />
      </div>
      <div className="c-dashboard-row__meta">
        <time
          className="c-dashboard-row__updated"
          dateTime={item.lastChangedAt}
          title={formatAbsoluteTime(item.lastChangedAt)}
        >
          {formatRelativeTime(item.lastChangedAt)}
        </time>
        <div className="c-dashboard-row__release">
          <span>正式</span>
          <strong>{item.latestRelease ? `v${item.latestRelease.version}` : '未发布'}</strong>
        </div>
      </div>
      <DashboardPackageActions item={item} />
    </div>
  );
}
