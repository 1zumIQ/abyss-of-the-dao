import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';

import {
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

import { PackageModerationAction } from './actions/package-moderation-action';
import { PublisherSecurityActions } from './actions/publisher-security-actions';
import {
  formatAdministrationDateTime,
  roleLabel,
  statusLabel,
} from './format';

type ReleaseItem = WorkshopPublisherReleaseHistoryReadModelV1['items'][number];

type PackageReleaseGroup = Readonly<{
  packageRecordId: string;
  packageId: string;
  availability: ReleaseItem['availability'];
  availabilityRevision: ReleaseItem['availabilityRevision'];
  availabilityUpdatedAt: ReleaseItem['availabilityUpdatedAt'];
  releases: readonly ReleaseItem[];
}>;

function groupPackageReleases(items: readonly ReleaseItem[]): PackageReleaseGroup[] {
  const groups = new Map<string, {
    packageRecordId: string;
    packageId: string;
    availability: ReleaseItem['availability'];
    availabilityRevision: ReleaseItem['availabilityRevision'];
    availabilityUpdatedAt: ReleaseItem['availabilityUpdatedAt'];
    releases: ReleaseItem[];
  }>();
  for (const item of items) {
    const current = groups.get(item.packageRecordId);
    if (current) {
      if (
        current.packageId !== item.packageId
        || current.availability !== item.availability
        || current.availabilityRevision !== item.availabilityRevision
        || current.availabilityUpdatedAt !== item.availabilityUpdatedAt
      ) {
        throw new TypeError(
          'Publisher release history contains inconsistent package availability tokens',
        );
      }
      current.releases.push(item);
    } else {
      groups.set(item.packageRecordId, {
        packageRecordId: item.packageRecordId,
        packageId: item.packageId,
        availability: item.availability,
        availabilityRevision: item.availabilityRevision,
        availabilityUpdatedAt: item.availabilityUpdatedAt,
        releases: [item],
      });
    }
  }
  return [...groups.values()];
}

function EmptyHistory({ children }: Readonly<{ children: string }>) {
  return <p className="c-admin-empty-note">{children}</p>;
}

export function PublisherDetail({
  actionsDisabled = false,
  publisher,
  punishments,
  releases,
  roleHistory,
  nextHrefs,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  releases: WorkshopPublisherReleaseHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
  onReadModelChanged?: () => void | Promise<unknown>;
  nextHrefs: Readonly<{
    punishments: Route | null;
    releases: Route | null;
    roles: Route | null;
  }>;
}>) {
  const packageGroups = groupPackageReleases(releases.items);

  return (
    <>
      <section className="c-panel">
        <div className="c-panel__body l-stack">
          <div className="c-admin-detail-head">
            <div className="c-admin-detail-head__copy">
              <h2>{publisher.displayName}</h2>
              <p className="c-muted">@{publisher.username}</p>
              <p className="c-admin-row__id c-mono">{publisher.publisherId}</p>
            </div>
            <div className="c-admin-badges">
              <Badge variant={publisher.status === 'banned' ? 'destructive' : 'secondary'}>
                {statusLabel(publisher.status)}
              </Badge>
              {publisher.roles.map((publisherRole) => (
                <Badge key={publisherRole} variant="outline">{roleLabel(publisherRole)}</Badge>
              ))}
            </div>
          </div>
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>状态版本号</dt>
              <dd>{publisher.securityRevision}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>内容包</dt>
              <dd>{publisher.packageCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>已发布包</dt>
              <dd>{publisher.publishedPackageCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>正式版本</dt>
              <dd>{publisher.releaseCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>建立于</dt>
              <dd>{formatAdministrationDateTime(publisher.createdAt)}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>最近活动</dt>
              <dd>{formatAdministrationDateTime(publisher.lastSeenAt)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section aria-labelledby="publisher-security-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-security-title">账号与权限</h2>
          <span className="c-panel__meta">封禁与角色变更</span>
        </div>
        <div className="c-panel__body l-stack">
          <p className="c-admin-note">
            每次操作都会核对页面显示的状态版本号与角色，状态已被他人改变时会要求刷新重试；
            填写的原因会保存在操作记录中，不会在公开发布者页面展示。
          </p>
          <PublisherSecurityActions
            disabled={actionsDisabled}
            onReadModelChanged={onReadModelChanged}
            publisher={publisher}
          />
        </div>
      </section>

      <section aria-labelledby="publisher-package-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-package-title">已发布内容</h2>
          <span className="c-panel__meta">按内容包分组的版本记录</span>
        </div>
        <div className="c-panel__body l-stack">
          {packageGroups.length === 0 ? (
            <EmptyHistory>该发布者尚无正式版本。</EmptyHistory>
          ) : (
            <div className="c-rowlist">
              {packageGroups.map((group) => (
                <div className="c-rowlist__row" key={group.packageRecordId}>
                  <div className="c-admin-row__main">
                    <div className="c-admin-row__title">
                      <h3 className="c-admin-row__name c-mono">{group.packageId}</h3>
                      <Badge
                        variant={group.availability === 'available' ? 'secondary' : 'destructive'}
                      >
                        {group.availability === 'available' ? '可用' : '已下架'}
                      </Badge>
                    </div>
                    <dl className="c-admin-facts">
                      <div className="c-admin-facts__item">
                        <dt>状态更新时间</dt>
                        <dd>{formatAdministrationDateTime(group.availabilityUpdatedAt)}</dd>
                      </div>
                      {group.availability === 'withdrawn' ? (
                        <div className="c-admin-facts__item">
                          <dt>下架时间</dt>
                          <dd>{formatAdministrationDateTime(group.availabilityUpdatedAt)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <ul className="c-admin-releases">
                      {group.releases.map((release) => (
                        <li
                          className="c-admin-releases__item"
                          key={`${release.packageId}:${release.version}:${release.publishedAt}`}
                        >
                          <span>v{release.version}</span>
                          <time dateTime={release.publishedAt}>
                            {formatAdministrationDateTime(release.publishedAt)}
                          </time>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="c-admin-row__actions">
                    <PackageModerationAction
                      availability={group.availability}
                      availabilityRevision={group.availabilityRevision}
                      availabilityUpdatedAt={group.availabilityUpdatedAt}
                      disabled={actionsDisabled}
                      onReadModelChanged={onReadModelChanged}
                      packageId={group.packageId}
                      packageRecordId={group.packageRecordId}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {nextHrefs.releases ? (
            <div className="c-admin-pagination">
              <Button asChild variant="outline">
                <WorkshopNavigationLink href={nextHrefs.releases}>
                  更早的版本
                </WorkshopNavigationLink>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="publisher-punishment-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-punishment-title">处罚历史</h2>
          <span className="c-panel__meta">早期记录可能没有保存原因，但状态变化都会保留</span>
        </div>
        <div className="c-panel__body l-stack">
          {punishments.items.length === 0 ? (
            <EmptyHistory>没有处罚记录。</EmptyHistory>
          ) : (
            <ol className="c-admin-audit">
              {punishments.items.map((item) => (
                <li className="c-admin-audit__item" key={item.eventId}>
                  <div className="c-admin-audit__head">
                    <strong>{statusLabel(item.previousStatus)} → {statusLabel(item.nextStatus)}</strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt)}
                    </time>
                  </div>
                  <p className="c-admin-audit__reason">{item.reason ?? '历史记录未保存原因'}</p>
                  <p className="c-admin-audit__actor c-mono">
                    操作者：{item.actorPublisherId ?? '系统或已移除身份'}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {nextHrefs.punishments ? (
            <div className="c-admin-pagination">
              <Button asChild variant="outline">
                <WorkshopNavigationLink href={nextHrefs.punishments}>
                  更早的处罚记录
                </WorkshopNavigationLink>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="publisher-role-history-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-role-history-title">权限变更记录</h2>
          <span className="c-panel__meta">授予、撤销与建号时的初始授予都保留独立记录</span>
        </div>
        <div className="c-panel__body l-stack">
          {roleHistory.items.length === 0 ? (
            <EmptyHistory>没有角色记录。</EmptyHistory>
          ) : (
            <ol className="c-admin-audit">
              {roleHistory.items.map((item) => (
                <li className="c-admin-audit__item" key={item.eventId}>
                  <div className="c-admin-audit__head">
                    <strong>
                      {item.action === 'bootstrap'
                        ? `初始授予${roleLabel(item.role)}`
                        : `${item.action === 'granted' ? '授予' : '撤销'}${roleLabel(item.role)}`}
                    </strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt)}
                    </time>
                  </div>
                  <p className="c-admin-audit__reason">{item.reason ?? '历史记录未保存原因'}</p>
                  <p className="c-admin-audit__actor c-mono">
                    操作者：{item.actorPublisherId ?? (
                      item.action === 'bootstrap'
                        ? '系统引导'
                        : item.reason === WORKSHOP_OPERATOR_ROLE_GRANT_REASON
                          ? 'CLI 运维'
                          : '系统或已移除身份'
                    )}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {nextHrefs.roles ? (
            <div className="c-admin-pagination">
              <Button asChild variant="outline">
                <WorkshopNavigationLink href={nextHrefs.roles}>
                  更早的角色记录
                </WorkshopNavigationLink>
              </Button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
