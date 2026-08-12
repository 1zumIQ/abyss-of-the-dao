import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import type { Route } from 'next';

import type {
  WorkshopPublisherListReadModelV1,
} from '@/modules/identity/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

import {
  formatAdministrationDateTime,
  roleLabel,
  statusLabel,
} from './format';
import { publisherAdministrationDetailRoute } from '@/modules/administration/routes';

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
    <section aria-label="发布者列表" className="l-stack">
      <form action="/workshop/admin/publishers" className="c-toolbar c-admin-filters" method="get">
        <label className="c-admin-filters__field">
          <span>账号状态</span>
          <NativeSelect defaultValue={status} name="status">
            <NativeSelectOption value="all">全部状态</NativeSelectOption>
            <NativeSelectOption value="active">正常</NativeSelectOption>
            <NativeSelectOption value="banned">已封禁</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="c-admin-filters__field">
          <span>账号权限</span>
          <NativeSelect defaultValue={role} name="role">
            <NativeSelectOption value="all">全部角色</NativeSelectOption>
            <NativeSelectOption value="moderator">审核员</NativeSelectOption>
            <NativeSelectOption value="admin">管理员</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="submit" variant="outline">筛选</Button>
      </form>

      {publishers.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">没有符合条件的发布者</p>
          <p className="c-empty__description">
            当前筛选条件下没有发布者，调整账号状态或角色试试。
          </p>
        </div>
      ) : (
        <div className="c-rowlist">
          {publishers.items.map((publisher) => (
            <div className="c-rowlist__row" key={publisher.publisherId}>
              <div className="c-admin-row__main">
                <div className="c-admin-row__title">
                  <h3 className="c-admin-row__name">{publisher.displayName}</h3>
                  <Badge variant={publisher.status === 'banned' ? 'destructive' : 'secondary'}>
                    {statusLabel(publisher.status)}
                  </Badge>
                  {publisher.roles.map((publisherRole) => (
                    <Badge key={publisherRole} variant="outline">
                      {roleLabel(publisherRole)}
                    </Badge>
                  ))}
                </div>
                <p className="c-admin-row__id">
                  @{publisher.username} · <span className="c-mono">{publisher.publisherId}</span>
                </p>
                <dl className="c-admin-facts">
                  <div className="c-admin-facts__item">
                    <dt>内容包</dt>
                    <dd>{publisher.packageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>已发布</dt>
                    <dd>{publisher.publishedPackageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>正式版本</dt>
                    <dd>{publisher.releaseCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>最近活动</dt>
                    <dd>{formatAdministrationDateTime(publisher.lastSeenAt)}</dd>
                  </div>
                </dl>
              </div>
              <div className="c-admin-row__actions">
                <Button asChild variant="outline">
                  <WorkshopNavigationLink href={publisherAdministrationDetailRoute(publisher.publisherId)}>
                    查看详情
                  </WorkshopNavigationLink>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {nextHref ? (
        <div className="c-admin-pagination">
          <Button asChild variant="outline">
            <WorkshopNavigationLink href={nextHref}>下一页</WorkshopNavigationLink>
          </Button>
        </div>
      ) : null}
    </section>
  );
}
