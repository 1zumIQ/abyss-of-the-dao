import { Badge } from '@daoyuan/ui/badge';

import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardStageV1,
} from '@/modules/authoring/domain';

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
          <span>{packageCoverInitial(item)}</span>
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
            <h3 className="c-dashboard-row__name">{item.displayName || item.slug}</h3>
            <Badge
              className="c-dashboard-tag"
              data-stage={item.stage}
              variant={stageBadgeVariant(item.stage)}
            >
              {DASHBOARD_STAGE_COPY[item.stage]}
            </Badge>
            {item.isReadOnly ? (
              <Badge className="c-dashboard-tag" data-kind="read-only" variant="outline">
                只读
              </Badge>
            ) : null}
          </div>
          <p className="c-dashboard-row__id c-mono c-truncate" title={item.packageId}>
            {item.packageId}
          </p>
        </div>
      </div>
      <div className="c-dashboard-row__pipeline">
        <DashboardStatusProgress stage={item.stage} />
      </div>
      <div className="c-dashboard-row__versions">
        <span>草稿 v{item.version ?? '—'}</span>
        <span>正式 {item.latestRelease?.version ?? '未发布'}</span>
      </div>
      <div className="c-dashboard-row__updated">
        <time dateTime={item.lastChangedAt} title={formatAbsoluteTime(item.lastChangedAt)}>
          {formatRelativeTime(item.lastChangedAt)}
        </time>
      </div>
      <DashboardPackageActions item={item} />
    </div>
  );
}
