'use client';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { packageTypeBadgeVariant, workflowStageBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { memo } from 'react';

import type { WorkshopAuthoringDashboardPackageV1 } from '@daoyuan/editor/authoring/domain';
import { CopyTextButton } from '../components/CopyTextButton';
import { draftAssetPreviewPath } from '../api/asset-preview';

import { PackageActions } from './PackageActions';
import { getDashboardStageCopy, StatusProgress } from './StatusProgress';
import { formatAbsoluteTime } from '@daoyuan/release-presentation/domain/format-time';

function packageCoverInitial(item: WorkshopAuthoringDashboardPackageV1, locale: Locale = DEFAULT_LOCALE): string {
  return Array.from((item.displayName || item.slug).trim())[0] ?? translate(messages, locale, "packagecoverinitial.work");
}

function DashboardPackageThumbnail({
  item,
}: Readonly<{ item: WorkshopAuthoringDashboardPackageV1 }>) {
  const { locale } = useLocale();
  const { ThumbnailImage } = useImageComponents();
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

export interface PackageRowProps {
  item: WorkshopAuthoringDashboardPackageV1;
  actionsDisabled?: boolean;
  canDelete?: boolean;
  /** Dashboard updates still refresh labels without rerendering unchanged row content. */
  relativeTime: string;
}

export const PackageRow = memo(function PackageRow({
  item,
  actionsDisabled = false,
  canDelete = true,
  relativeTime,
}: PackageRowProps) {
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
            <Badge variant={packageTypeBadgeVariant(item.packageType)}>
              {item.packageType === 'dlc' ? translateCopy("dashboardpackagerow.officialDlc") : 'MOD'}
            </Badge>
            <h3 className="c-dashboard-row__name" title={item.displayName || item.slug}>
              {item.displayName || item.slug}
            </h3>
          </div>
          <p className="c-dashboard-row__id">
            <Badge className="tabular-nums" multiline variant="outline">
              {item.version ? `v${item.version}` : translateCopy("dashboardpackagerow.versionNotSet")}
            </Badge>
            {item.isReadOnly ? (
              <Badge variant="outline">
                {translateCopy("readOnlyVersion")}</Badge>
            ) : null}
            <code className="c-mono c-truncate" title={item.packageId}>
              {workshopPackageLocalNameOf(item.packageId)}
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
        <Badge className="c-dashboard-row__stage" variant={workflowStageBadgeVariant(item.stage)}>
          {getDashboardStageCopy(locale)[item.stage]}
        </Badge>
        <StatusProgress stage={item.stage} />
      </div>
      <div className="c-dashboard-row__meta">
        <time
          className="c-dashboard-row__updated"
          dateTime={item.lastChangedAt}
          title={formatAbsoluteTime(item.lastChangedAt, locale)}
        >
          {relativeTime}
        </time>
        <div className="c-dashboard-row__release">
          <span>{translateCopy("published")}</span>
          <strong title={item.latestRelease ? `v${item.latestRelease.version}` : undefined}>{item.latestRelease ? `v${item.latestRelease.version}` : translateCopy("dashboardpackagerow.unpublished")}</strong>
        </div>
      </div>
      <PackageActions disabled={actionsDisabled} item={item} canDelete={canDelete} />
    </div>
  );
});
