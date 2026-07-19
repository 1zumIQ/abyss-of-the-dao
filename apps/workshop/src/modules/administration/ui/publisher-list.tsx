import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import Link from 'next/link';
import type { Route } from 'next';

import type {
  WorkshopPublisherListReadModelV1,
} from '@/modules/identity/domain';

import {
  formatAdministrationDateTime,
  roleLabel,
  statusLabel,
} from './format';
import styles from './administration.module.css';
import { publisherAdministrationDetailRoute } from './routes';

export function PublisherList({
  publishers,
  status,
  role,
  nextHref,
}: Readonly<{
  publishers: WorkshopPublisherListReadModelV1;
  status: 'active' | 'all' | 'banned';
  role: 'admin' | 'all' | 'moderator';
  nextHref: Route | null;
}>) {
  return (
    <section aria-labelledby="publisher-list-title" className={styles.cAdministrationPanel}>
      <div className={styles.cAdministrationPanelHeader}>
        <div>
          <h2 id="publisher-list-title">发布者</h2>
          <p>按公开 publisher ID 稳定分页；此处不传输 Discord subject 或内部 profile ID。</p>
        </div>
        <form action="/workshop/admin/publishers" className={styles.cAdministrationFilters} method="get">
          <label>
            <span>账号状态</span>
            <NativeSelect defaultValue={status} name="status">
              <NativeSelectOption value="all">全部状态</NativeSelectOption>
              <NativeSelectOption value="active">正常</NativeSelectOption>
              <NativeSelectOption value="banned">已封禁</NativeSelectOption>
            </NativeSelect>
          </label>
          <label>
            <span>当前角色</span>
            <NativeSelect defaultValue={role} name="role">
              <NativeSelectOption value="all">全部角色</NativeSelectOption>
              <NativeSelectOption value="moderator">审核员</NativeSelectOption>
              <NativeSelectOption value="admin">管理员</NativeSelectOption>
            </NativeSelect>
          </label>
          <Button type="submit" variant="outline">筛选</Button>
        </form>
      </div>

      {publishers.items.length === 0 ? (
        <div className={styles.cAdministrationEmpty}>当前筛选条件下没有发布者。</div>
      ) : (
        <ul className={styles.cPublisherList}>
          {publishers.items.map((publisher) => (
            <li key={publisher.publisherId}>
              <div className={styles.cPublisherIdentity}>
                <div>
                  <h3>{publisher.displayName}</h3>
                  <p>@{publisher.username}</p>
                </div>
                <div className={styles.cAdministrationBadges}>
                  <Badge variant={publisher.status === 'banned' ? 'destructive' : 'secondary'}>
                    {statusLabel(publisher.status)}
                  </Badge>
                  {publisher.roles.map((publisherRole) => (
                    <Badge key={publisherRole} variant="outline">
                      {roleLabel(publisherRole)}
                    </Badge>
                  ))}
                </div>
              </div>
              <dl className={styles.cPublisherFacts}>
                <div><dt>内容包</dt><dd>{publisher.packageCount}</dd></div>
                <div><dt>已发布</dt><dd>{publisher.publishedPackageCount}</dd></div>
                <div><dt>Release</dt><dd>{publisher.releaseCount}</dd></div>
                <div>
                  <dt>最近活动</dt>
                  <dd>{formatAdministrationDateTime(publisher.lastSeenAt)}</dd>
                </div>
              </dl>
              <p className={styles.cAdministrationCode}>{publisher.publisherId}</p>
              <Link
                className={styles.cAdministrationTextLink}
                href={publisherAdministrationDetailRoute(publisher.publisherId)}
              >
                查看治理详情
              </Link>
            </li>
          ))}
        </ul>
      )}

      {nextHref ? (
        <div className={styles.cAdministrationPagination}>
          <Link className={styles.cAdministrationTextLink} href={nextHref}>下一页</Link>
        </div>
      ) : null}
    </section>
  );
}
