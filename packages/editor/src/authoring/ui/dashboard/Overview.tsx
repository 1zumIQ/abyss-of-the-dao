'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { memo } from 'react';
import type {
  WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthoringDashboardPageV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';

import {
  StatIcon,
  type StatIconName,
} from './Icons';
import { QuotaMeter } from './QuotaMeter';

export type DashboardStatFilter = 'owned' | 'dlc' | 'drafts' | 'review' | 'published';

export interface OverviewProps {
  activeStat: DashboardStatFilter | null;
  /** Null while another ownership scope's counts load. */
  counts: WorkshopAuthoringDashboardPageV1['counts'] | null;
  usage: WorkshopAuthoringDashboardV1['usage'];
  onToggleStat: (stat: DashboardStatFilter) => void;
}

export const Overview = memo(function Overview({
  activeStat,
  counts,
  usage,
  onToggleStat,
}: OverviewProps) {
  const translateCopy = useTranslations(messages);
  const items: readonly { key: DashboardStatFilter; label: string; icon: StatIconName; count: number | undefined }[] = [
    { key: 'owned', label: 'MOD', icon: 'layers', count: counts?.modCount },
    { key: 'dlc', label: 'DLC', icon: 'puzzle', count: counts?.manageableDlcCount },
    { key: 'drafts', label: translateCopy('dashboardStatItems.drafting'), icon: 'file', count: counts?.mutableDraftCount },
    { key: 'review', label: translateCopy('dashboardStatItems.inReview'), icon: 'clock', count: counts?.pendingReviewCount },
    { key: 'published', label: translateCopy('dashboardStatItems.published'), icon: 'check', count: counts?.publishedPackageCount },
  ];
  return (
    <section className="c-dashboard-overview" aria-label={translateCopy("dashboardoverview.creationOverviewAndUsage")}>
      <div
        className="c-dashboard-overview__stats"
        role="group"
        aria-label={translateCopy("dashboardoverview.selectAStatisticToFilterYourWorks")}
        aria-busy={counts === null}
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
              {item.count ?? '–'}
            </strong>
          </button>
        ))}
      </div>
      <div className="c-dashboard-overview__usage">
        <h2 className="sr-only">{translateCopy("creationUsage")}</h2>
        <QuotaMeter
          compact
          label={translateCopy("dashboardoverview.unpublishedContent")}
          usedBytes={usage.unpublishedContentBytes}
          quotaBytes={usage.unpublishedContentQuotaBytes}
          detail={translateCopy("dashboardoverview.includesDraftsAndContentInReviewPublishingOrFailed")}
        />
        <QuotaMeter
          compact
          label={translateCopy("dashboardoverview.assetStorage")}
          usedBytes={usage.privateBlobUsedBytes}
          quotaBytes={usage.privateBlobQuotaBytes}
          breakdown={[
            { label: translateCopy("dashboardoverview.savedAssets"), bytes: usage.unpublishedPrivateBlobBytes },
            { label: translateCopy("dashboardoverview.reservedUploadSpace"), bytes: usage.privateBlobReservedBytes },
          ]}
          detail={translateCopy("dashboardoverview.assetStorageQuotaDescription")}
        />
      </div>
    </section>
  );
});
