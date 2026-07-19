import { Badge } from '@daoyuan/ui/badge';
import Link from 'next/link';
import type { Route } from 'next';

import type {
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherReleaseHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';

import { PackageModerationAction } from './actions/package-moderation-action';
import { PublisherSecurityActions } from './actions/publisher-security-actions';
import {
  formatAdministrationDateTime,
  roleLabel,
  statusLabel,
} from './format';
import styles from './administration.module.css';

type ReleaseItem = WorkshopPublisherReleaseHistoryReadModelV1['items'][number];

type PackageReleaseGroup = Readonly<{
  packageRecordId: string;
  packageId: string;
  deletedAt: string | null;
  updatedAt: string;
  releases: readonly ReleaseItem[];
}>;

function groupPackageReleases(items: readonly ReleaseItem[]): PackageReleaseGroup[] {
  const groups = new Map<string, {
    packageRecordId: string;
    packageId: string;
    deletedAt: string | null;
    updatedAt: string;
    releases: ReleaseItem[];
  }>();
  for (const item of items) {
    const current = groups.get(item.packageRecordId);
    if (current) {
      current.releases.push(item);
    } else {
      groups.set(item.packageRecordId, {
        packageRecordId: item.packageRecordId,
        packageId: item.packageId,
        deletedAt: item.deletedAt,
        updatedAt: item.updatedAt,
        releases: [item],
      });
    }
  }
  return [...groups.values()];
}

function EmptyHistory({ children }: Readonly<{ children: string }>) {
  return <p className={styles.cAdministrationEmptyCompact}>{children}</p>;
}

export function PublisherDetail({
  publisher,
  punishments,
  releases,
  roleHistory,
  nextHrefs,
}: Readonly<{
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  releases: WorkshopPublisherReleaseHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
  nextHrefs: Readonly<{
    punishments: Route | null;
    releases: Route | null;
    roles: Route | null;
  }>;
}>) {
  const packageGroups = groupPackageReleases(releases.items);

  return (
    <>
      <section className={styles.cAdministrationPanel}>
        <div className={styles.cPublisherDetailHeader}>
          <div>
            <p className={styles.cAdministrationEyebrow}>Publisher</p>
            <h2>{publisher.displayName}</h2>
            <p className={styles.cAdministrationMuted}>@{publisher.username}</p>
            <p className={styles.cAdministrationCode}>{publisher.publisherId}</p>
          </div>
          <div className={styles.cAdministrationBadges}>
            <Badge variant={publisher.status === 'banned' ? 'destructive' : 'secondary'}>
              {statusLabel(publisher.status)}
            </Badge>
            {publisher.roles.map((publisherRole) => (
              <Badge key={publisherRole} variant="outline">{roleLabel(publisherRole)}</Badge>
            ))}
          </div>
        </div>
        <dl className={styles.cPublisherFactsLarge}>
          <div><dt>安全修订</dt><dd>{publisher.securityRevision}</dd></div>
          <div><dt>内容包</dt><dd>{publisher.packageCount}</dd></div>
          <div><dt>已发布包</dt><dd>{publisher.publishedPackageCount}</dd></div>
          <div><dt>Release</dt><dd>{publisher.releaseCount}</dd></div>
          <div><dt>建立于</dt><dd>{formatAdministrationDateTime(publisher.createdAt)}</dd></div>
          <div><dt>最近活动</dt><dd>{formatAdministrationDateTime(publisher.lastSeenAt)}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="publisher-security-title" className={styles.cAdministrationPanel}>
        <div className={styles.cAdministrationPanelHeader}>
          <div>
            <h2 id="publisher-security-title">状态与角色</h2>
            <p>每条命令绑定当前 security revision、状态或角色分配，并写入原因审计。</p>
          </div>
        </div>
        <PublisherSecurityActions publisher={publisher} />
      </section>

      <section aria-labelledby="publisher-package-title" className={styles.cAdministrationPanel}>
        <div className={styles.cAdministrationPanelHeader}>
          <div>
            <h2 id="publisher-package-title">已发布内容与 Release</h2>
            <p>计数与历史保留已下架内容；下架不会删除不可变 Release、artifact 或 Blob。</p>
          </div>
        </div>
        {packageGroups.length === 0 ? (
          <EmptyHistory>该发布者尚无正式 Release。</EmptyHistory>
        ) : (
          <ul className={styles.cPackageGovernanceList}>
            {packageGroups.map((group) => (
              <li key={group.packageRecordId}>
                <div className={styles.cPackageGovernanceHeader}>
                  <div>
                    <h3>{group.packageId}</h3>
                    <p>
                      可见性更新于 {formatAdministrationDateTime(group.updatedAt)}
                    </p>
                  </div>
                  <Badge variant={group.deletedAt === null ? 'secondary' : 'destructive'}>
                    {group.deletedAt === null ? '公开' : '已下架'}
                  </Badge>
                </div>
                {group.deletedAt ? (
                  <p className={styles.cAdministrationMuted}>
                    下架于 {formatAdministrationDateTime(group.deletedAt)}
                  </p>
                ) : null}
                <ul className={styles.cReleaseList}>
                  {group.releases.map((release) => (
                    <li key={`${release.packageId}:${release.version}:${release.publishedAt}`}>
                      <span>v{release.version}</span>
                      <time dateTime={release.publishedAt}>
                        {formatAdministrationDateTime(release.publishedAt)}
                      </time>
                    </li>
                  ))}
                </ul>
                <PackageModerationAction
                  deletedAt={group.deletedAt}
                  expectedUpdatedAt={group.updatedAt}
                  packageRecordId={group.packageRecordId}
                />
              </li>
            ))}
          </ul>
        )}
        {nextHrefs.releases ? (
          <div className={styles.cAdministrationPagination}>
            <Link className={styles.cAdministrationTextLink} href={nextHrefs.releases}>
              更早的 Release
            </Link>
          </div>
        ) : null}
      </section>

      <div className={styles.cAdministrationAuditGrid}>
        <section aria-labelledby="publisher-punishment-title" className={styles.cAdministrationPanel}>
          <div className={styles.cAdministrationPanelHeader}>
            <div>
              <h2 id="publisher-punishment-title">处罚历史</h2>
              <p>Legacy 记录可能没有原因，但状态转换仍保留。</p>
            </div>
          </div>
          {punishments.items.length === 0 ? (
            <EmptyHistory>没有处罚记录。</EmptyHistory>
          ) : (
            <ol className={styles.cAuditList}>
              {punishments.items.map((item) => (
                <li key={item.eventId}>
                  <div>
                    <strong>{statusLabel(item.previousStatus)} → {statusLabel(item.nextStatus)}</strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt)}
                    </time>
                  </div>
                  <p>{item.reason ?? 'Legacy 记录未保存原因'}</p>
                  <p className={styles.cAdministrationCode}>
                    操作者：{item.actorPublisherId ?? '系统或已移除身份'}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {nextHrefs.punishments ? (
            <div className={styles.cAdministrationPagination}>
              <Link className={styles.cAdministrationTextLink} href={nextHrefs.punishments}>
                更早的处罚记录
              </Link>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="publisher-role-history-title" className={styles.cAdministrationPanel}>
          <div className={styles.cAdministrationPanelHeader}>
            <div>
              <h2 id="publisher-role-history-title">角色审计</h2>
              <p>每次授予、撤销和初始 bootstrap 都保留独立记录。</p>
            </div>
          </div>
          {roleHistory.items.length === 0 ? (
            <EmptyHistory>没有角色记录。</EmptyHistory>
          ) : (
            <ol className={styles.cAuditList}>
              {roleHistory.items.map((item) => (
                <li key={item.eventId}>
                  <div>
                    <strong>
                      {item.action === 'bootstrap'
                        ? `初始授予${roleLabel(item.role)}`
                        : `${item.action === 'granted' ? '授予' : '撤销'}${roleLabel(item.role)}`}
                    </strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt)}
                    </time>
                  </div>
                  <p>{item.reason ?? 'Legacy 或 bootstrap 记录未保存原因'}</p>
                  <p className={styles.cAdministrationCode}>
                    操作者：{item.actorPublisherId ?? '系统或已移除身份'}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {nextHrefs.roles ? (
            <div className={styles.cAdministrationPagination}>
              <Link className={styles.cAdministrationTextLink} href={nextHrefs.roles}>
                更早的角色记录
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
