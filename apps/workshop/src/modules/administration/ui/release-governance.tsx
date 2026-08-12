import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

import { packageGovernanceRoute } from '@/modules/administration/routes';
import { ReleaseModerationAction } from './actions/release-moderation-action';
import { formatAdministrationDateTime } from './format';

export function ReleaseGovernance({
  actionsDisabled = false,
  nextHref,
  onReadModelChanged,
  releases,
}: Readonly<{
  actionsDisabled?: boolean;
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
  releases: WorkshopPackageReleaseGovernanceReadModelV1;
}>) {
  const pkg = releases.package;

  return (
    <>
      <section className="c-panel">
        <div className="c-panel__body l-stack">
          <div className="c-admin-detail-head">
            <div className="c-admin-detail-head__copy">
              <h2 className="c-mono">{pkg.packageId}</h2>
              <p className="c-admin-row__id">
                {pkg.ownerPublisherId === null
                  ? '平台官方内容'
                  : `发布者 ${pkg.ownerPublisherId}`}
              </p>
            </div>
            <div className="c-admin-badges">
              <Badge variant="outline">
                {pkg.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
              </Badge>
              <Badge
                variant={pkg.availability === 'available' ? 'secondary' : 'destructive'}
              >
                {pkg.availability === 'available' ? '内容包可用' : '内容包已下架'}
              </Badge>
            </div>
          </div>
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>首次发布</dt>
              <dd>{formatAdministrationDateTime(pkg.firstPublishedAt)}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>内容包状态版本号</dt>
              <dd>{pkg.availabilityRevision}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>内容包状态更新</dt>
              <dd>{formatAdministrationDateTime(pkg.availabilityUpdatedAt)}</dd>
            </div>
          </dl>
          {pkg.availability === 'withdrawn' ? (
            <p className="c-admin-note">
              内容包当前已下架，但仍可单独调整每个正式版本是否公开。公开目录会继续
              保留历史记录，不会恢复整个内容包。
            </p>
          ) : null}
          <div>
            <Button asChild variant="ghost">
              <WorkshopNavigationLink href={packageGovernanceRoute()}>
                返回内容管理
              </WorkshopNavigationLink>
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="package-release-governance-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="package-release-governance-title">
            正式版本
          </h2>
          <span className="c-panel__meta">按发布时间倒序，可单独管理每个版本</span>
        </div>
        <div className="c-panel__body l-stack">
          {releases.items.length === 0 ? (
            <p className="c-admin-empty-note">该内容包没有正式版本。</p>
          ) : (
            <div className="c-rowlist">
              {releases.items.map((release) => (
                <div className="c-rowlist__row" key={release.releaseId}>
                  <div className="c-admin-row__main">
                    <div className="c-admin-row__title">
                      <h3 className="c-admin-row__name">v{release.version}</h3>
                      <Badge
                        variant={release.availability === 'available'
                          ? 'secondary'
                          : 'destructive'}
                      >
                        {release.availability === 'available' ? '可用' : '已撤下'}
                      </Badge>
                    </div>
                    <p className="c-admin-row__id c-mono">{release.releaseId}</p>
                    <dl className="c-admin-facts">
                      <div className="c-admin-facts__item">
                        <dt>发布时间</dt>
                        <dd>{formatAdministrationDateTime(release.publishedAt)}</dd>
                      </div>
                      <div className="c-admin-facts__item">
                        <dt>状态版本号</dt>
                        <dd>{release.availabilityRevision}</dd>
                      </div>
                      <div className="c-admin-facts__item">
                        <dt>状态更新</dt>
                        <dd>{formatAdministrationDateTime(release.availabilityUpdatedAt)}</dd>
                      </div>
                      <div className="c-admin-facts__item">
                        <dt>撤下时间</dt>
                        <dd>
                          {release.yankedAt
                            ? formatAdministrationDateTime(release.yankedAt)
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="c-admin-row__actions">
                    <ReleaseModerationAction
                      availability={release.availability}
                      availabilityRevision={release.availabilityRevision}
                      availabilityUpdatedAt={release.availabilityUpdatedAt}
                      disabled={actionsDisabled}
                      onReadModelChanged={onReadModelChanged}
                      packageId={pkg.packageId}
                      packageRecordId={pkg.packageRecordId}
                      releaseId={release.releaseId}
                      version={release.version}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {nextHref ? (
            <div className="c-admin-pagination">
              <Button asChild variant="outline">
                <WorkshopNavigationLink href={nextHref}>
                  更早的版本
                </WorkshopNavigationLink>
              </Button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
