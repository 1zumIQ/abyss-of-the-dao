'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { memo } from 'react';
import type {
  WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain';

import {
  StatIcon,
  type StatIconName,
} from './Icons';
import { QuotaMeter } from './QuotaMeter';

export type DashboardStatFilter = 'owned' | 'dlc' | 'drafts' | 'review' | 'published';

export interface OverviewProps {
  activeStat: DashboardStatFilter | null;
  dashboard: WorkshopAuthoringDashboardV1;
  modCount: number;
  onToggleStat: (stat: DashboardStatFilter) => void;
}

export const Overview = memo(function Overview({
  activeStat,
  dashboard,
  modCount,
  onToggleStat,
}: OverviewProps) {
  const translateCopy = useTranslations(messages);
  const items: readonly { key: DashboardStatFilter; label: string; icon: StatIconName; count: number }[] = [
    { key: 'owned', label: 'MOD', icon: 'layers', count: modCount },
    { key: 'dlc', label: 'DLC', icon: 'puzzle', count: dashboard.counts.manageableDlcCount },
    { key: 'drafts', label: translateCopy('dashboardStatItems.drafting'), icon: 'file', count: dashboard.counts.mutableDraftCount },
    { key: 'review', label: translateCopy('dashboardStatItems.inReview'), icon: 'clock', count: dashboard.counts.pendingReviewCount },
    { key: 'published', label: translateCopy('dashboardStatItems.published'), icon: 'check', count: dashboard.counts.publishedPackageCount },
  ];
  return (
    <section className="c-dashboard-overview" aria-label={translateCopy("dashboardoverview.creationOverviewAndUsage")}>
      <div
        className="c-dashboard-overview__stats"
        role="group"
        aria-label={translateCopy("dashboardoverview.selectAStatisticToFilterYourWorks")}
      >
        {items.map((item) => (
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
              {item.count}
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
