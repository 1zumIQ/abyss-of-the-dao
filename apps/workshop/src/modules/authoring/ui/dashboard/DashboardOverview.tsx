import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';

import {
  DashboardStatIcon,
  type DashboardStatIconName,
} from './DashboardIcons';
import { formatBytes, QuotaMeter } from './QuotaMeter';

export type DashboardStatFilter = 'owned' | 'dlc' | 'drafts' | 'review' | 'published';

// 统计条与服务端 counts 的口径对应关系:
// - owned / dlc 对应按类型计数。
// - drafts 含草稿与校验中的草稿。
// - review 只含已提交和等待人工审核。
// - published 以存在正式版本为准。
export const DASHBOARD_STAT_ITEMS: ReadonlyArray<Readonly<{
  key: DashboardStatFilter;
  label: string;
  icon: DashboardStatIconName;
  count: (dashboard: WorkshopAuthoringDashboardV1) => number;
  matches: (item: WorkshopAuthoringDashboardPackageV1) => boolean;
}>> = [
  {
    key: 'owned',
    label: '自有 MOD',
    icon: 'layers',
    count: (dashboard) => dashboard.counts.ownedModCount,
    matches: (item) => item.packageType === 'mod',
  },
  {
    key: 'dlc',
    label: '可管理 DLC',
    icon: 'puzzle',
    count: (dashboard) => dashboard.counts.manageableDlcCount,
    matches: (item) => item.packageType === 'dlc',
  },
  {
    key: 'drafts',
    label: '草稿中',
    icon: 'file',
    count: (dashboard) => dashboard.counts.mutableDraftCount,
    matches: (item) => item.stage === 'draft' || item.stage === 'validating',
  },
  {
    key: 'review',
    label: '审核中',
    icon: 'clock',
    count: (dashboard) => dashboard.counts.pendingReviewCount,
    matches: (item) => item.stage === 'submitted' || item.stage === 'awaiting_review',
  },
  {
    key: 'published',
    label: '已发布',
    icon: 'check',
    count: (dashboard) => dashboard.counts.publishedPackageCount,
    matches: (item) => item.latestRelease !== null,
  },
];

export interface DashboardOverviewProps {
  activeStat: DashboardStatFilter | null;
  dashboard: WorkshopAuthoringDashboardV1;
  onToggleStat: (stat: DashboardStatFilter) => void;
}

export function DashboardOverview({
  activeStat,
  dashboard,
  onToggleStat,
}: DashboardOverviewProps) {
  return (
    <section className="c-dashboard-overview" aria-label="创作概览与用量">
      <div
        className="c-dashboard-overview__stats"
        role="group"
        aria-label="点击统计项目过滤作品列表"
      >
        {DASHBOARD_STAT_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className="c-dashboard-overview__stat"
            aria-pressed={activeStat === item.key}
            onClick={() => onToggleStat(item.key)}
          >
            <DashboardStatIcon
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
        <h2 className="sr-only">创作用量</h2>
        <QuotaMeter
          compact
          label="草稿内容"
          usedBytes={dashboard.usage.mutableDraftBytes}
          quotaBytes={dashboard.usage.mutableDraftQuotaBytes}
          detail="所有未发布草稿的内容大小总和。"
        />
        <QuotaMeter
          compact
          label="图片空间"
          usedBytes={dashboard.usage.privateBlobUsedBytes}
          quotaBytes={dashboard.usage.privateBlobQuotaBytes}
          breakdown={[
            { label: '实际存储', bytes: dashboard.usage.privateBlobBytes },
            { label: '上传预留', bytes: dashboard.usage.privateBlobReservedBytes },
          ]}
          detail={`实际存储 ${formatBytes(dashboard.usage.privateBlobBytes)}，上传预留 ${formatBytes(dashboard.usage.privateBlobReservedBytes)}。`}
        />
      </div>
    </section>
  );
}
