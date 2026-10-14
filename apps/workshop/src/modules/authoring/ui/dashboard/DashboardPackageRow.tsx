'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';
import { Badge } from '@daoyuan/ui/badge';
import { ThumbnailImage } from '#workshop/image-components';

import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardStageV1,
} from '@/modules/authoring/domain';
import { CopyTextButton } from '@/modules/authoring/ui/components/CopyTextButton';
import { draftAssetPreviewPath } from '@/modules/authoring/ui/api/asset-preview';

import { DashboardPackageActions } from './DashboardPackageActions';
import { getDashboardStageCopy, DashboardStatusProgress } from './DashboardStatusProgress';
import { formatAbsoluteTime, formatRelativeTime } from './format';

function stageBadgeVariant(stage: WorkshopAuthoringDashboardStageV1) {
  if (stage === 'rejected' || stage === 'publish_failed') return 'destructive' as const;
  if (stage === 'published') return 'default' as const;
  if (stage === 'removed') return 'secondary' as const;
  return 'outline' as const;
}

function packageCoverInitial(item: WorkshopAuthoringDashboardPackageV1, locale: Locale = DEFAULT_LOCALE): string {
  return Array.from((item.displayName || item.slug).trim())[0] ?? translate(messages, locale, "packagecoverinitial.work");
}

function DashboardPackageThumbnail({
  item,
}: Readonly<{ item: WorkshopAuthoringDashboardPackageV1 }>) {
  const { locale } = useLocale();
  const fallback = <span>{packageCoverInitial(item, locale)}</span>;
  if (!item.thumbnailPreview) return fallback;
  return (
    <ThumbnailImage
      className="c-dashboard-row__cover-image"
      source={{
        url: draftAssetPreviewPath(item.thumbnailPreview),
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
  actionsDisabled?: boolean;
}

export function DashboardPackageRow({ item, actionsDisabled = false }: DashboardPackageRowProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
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
              {item.packageType === 'dlc' ? translateCopy("dashboardpackagerow.officialDlc") : 'MOD'}
            </Badge>
            <h3 className="c-dashboard-row__name" title={item.displayName || item.slug}>
              {item.displayName || item.slug}
            </h3>
          </div>
          <p className="c-dashboard-row__id">
            <Badge
              className="c-dashboard-tag c-dashboard-row__version"
              data-kind="version"
              variant="outline"
            >
              {item.version ? `v${item.version}` : translateCopy("dashboardpackagerow.versionNotSet")}
            </Badge>
            {item.isReadOnly ? (
              <Badge className="c-dashboard-tag" data-kind="read-only" variant="outline">
                {translateCopy("readOnlyVersion")}</Badge>
            ) : null}
            <code className="c-mono c-truncate" title={item.packageId}>
              {item.packageId}
            </code>
            <CopyTextButton
              className="c-dashboard-row__copy"
              label={translateCopy("dashboardpackagerow.copyPackageIdentifier")}
              variant="ghost"
              value={item.packageId}
            />
          </p>
        </div>
      </div>
      <div className="c-dashboard-row__pipeline">
        <Badge
          className="c-dashboard-tag c-dashboard-row__stage"
          data-stage={item.stage}
          variant={stageBadgeVariant(item.stage)}
        >
          {getDashboardStageCopy(locale)[item.stage]}
        </Badge>
        <DashboardStatusProgress stage={item.stage} />
      </div>
      <div className="c-dashboard-row__meta">
        <time
          className="c-dashboard-row__updated"
          dateTime={item.lastChangedAt}
          title={formatAbsoluteTime(item.lastChangedAt, locale)}
        >
          {formatRelativeTime(item.lastChangedAt, undefined, locale)}
        </time>
        <div className="c-dashboard-row__release">
          <span>{translateCopy("published")}</span>
          <strong>{item.latestRelease ? `v${item.latestRelease.version}` : translateCopy("dashboardpackagerow.unpublished")}</strong>
        </div>
      </div>
      <DashboardPackageActions disabled={actionsDisabled} item={item} />
    </div>
  );
}
