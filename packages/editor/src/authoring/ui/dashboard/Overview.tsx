'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { memo } from 'react';
import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain';

import {
  StatIcon,
  type StatIconName,
} from './Icons';
import { QuotaMeter } from './QuotaMeter';

export type DashboardStatFilter = 'owned' | 'dlc' | 'drafts' | 'review' | 'published';

// Overview statistics match server counts for authors. Admin MOD counts use
// the manageable package rows because ownedModCount intentionally stays owner-only.
// DLC counts packages by type.
// drafts includes drafts and validation in progress.
// review includes submitted content awaiting manual review.
// published requires an existing published release.
export function getDashboardStatItems(locale: Locale = DEFAULT_LOCALE): ReadonlyArray<Readonly<{
  key: DashboardStatFilter;
  label: string;
  icon: StatIconName;
  count: (dashboard: WorkshopAuthoringDashboardV1) => number;
  matches: (item: WorkshopAuthoringDashboardPackageV1) => boolean;
}>> {
  return [
  {
    key: 'owned',
    label: 'MOD',
    icon: 'layers',
    count: (dashboard) => dashboard.permissions.canCreateDlc
      ? dashboard.packages.filter((item) => item.packageType === 'mod').length
      : dashboard.counts.ownedModCount,
    matches: (item) => item.packageType === 'mod',
  },
  {
    key: 'dlc',
    label: 'DLC',
    icon: 'puzzle',
    count: (dashboard) => dashboard.counts.manageableDlcCount,
    matches: (item) => item.packageType === 'dlc',
  },
  {
    key: 'drafts',
    label: translate(messages, locale, "dashboardStatItems.drafting"),
    icon: 'file',
    count: (dashboard) => dashboard.counts.mutableDraftCount,
    matches: (item) => item.stage === 'draft' || item.stage === 'validating',
  },
  {
    key: 'review',
    label: translate(messages, locale, "dashboardStatItems.inReview"),
    icon: 'clock',
    count: (dashboard) => dashboard.counts.pendingReviewCount,
    matches: (item) => item.stage === 'awaiting_review',
  },
  {
    key: 'published',
    label: translate(messages, locale, "dashboardStatItems.published"),
    icon: 'check',
    count: (dashboard) => dashboard.counts.publishedPackageCount,
    matches: (item) => item.latestRelease !== null,
  },
];
}

export interface OverviewProps {
  activeStat: DashboardStatFilter | null;
  dashboard: WorkshopAuthoringDashboardV1;
  onToggleStat: (stat: DashboardStatFilter) => void;
}

export const Overview = memo(function Overview({
  activeStat,
  dashboard,
  onToggleStat,
}: OverviewProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <section className="c-dashboard-overview" aria-label={translateCopy("dashboardoverview.creationOverviewAndUsage")}>
      <div
        className="c-dashboard-overview__stats"
        role="group"
        aria-label={translateCopy("dashboardoverview.selectAStatisticToFilterYourWorks")}
      >
        {getDashboardStatItems(locale).map((item) => (
          <button
            key={item.key}
            type="button"
            className="c-dashboard-overview__stat"
            aria-pressed={activeStat === item.key}
            onClick={() => onToggleStat(item.key)}
          >
            <StatIcon
              className="c-dashboard-overview__stat-icon"
              name={item.icon}
              aria-hidden="true"
            />
            <span className="c-dashboard-overview__stat-label">{item.label}</span>
            <strong className="c-dashboard-overview__stat-value">
              {item.count(dashboard)}
            </strong>
          </button>
        ))}
      </div>
      <div className="c-dashboard-overview__usage">
        <h2 className="sr-only">{translateCopy("creationUsage")}</h2>
        <QuotaMeter
          compact
          label={translateCopy("dashboardoverview.unpublishedContent")}
          usedBytes={dashboard.usage.unpublishedContentBytes}
          quotaBytes={dashboard.usage.unpublishedContentQuotaBytes}
          detail={translateCopy("dashboardoverview.includesDraftsAndContentInReviewPublishingOrFailed")}
        />
        <QuotaMeter
          compact
          label={translateCopy("dashboardoverview.assetStorage")}
          usedBytes={dashboard.usage.privateBlobUsedBytes}
          quotaBytes={dashboard.usage.privateBlobQuotaBytes}
          breakdown={[
            { label: translateCopy("dashboardoverview.savedAssets"), bytes: dashboard.usage.unpublishedPrivateBlobBytes },
            { label: translateCopy("dashboardoverview.reservedUploadSpace"), bytes: dashboard.usage.privateBlobReservedBytes },
          ]}
          detail={translateCopy("dashboardoverview.assetStorageQuotaDescription")}
        />
      </div>
    </section>
  );
});
