import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import type { Route } from 'next';

import type {
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceReadModelV2,
  WorkshopPackageGovernanceTypeFilter,
} from '@/modules/moderation/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

import { PackageModerationAction } from './actions/package-moderation-action';
import { formatAdministrationDateTime } from './format';
import { packageReleaseGovernanceRoute } from '@/modules/administration/routes';

const packageTypeLabels = Object.freeze({
  dlc: '官方 DLC',
  mod: '社区 MOD',
});

export function PackageGovernance({
  actionsDisabled = false,
  deletion,
  nextHref,
  onReadModelChanged,
  packageType,
  packages,
}: Readonly<{
  actionsDisabled?: boolean;
  deletion: WorkshopPackageGovernanceDeletionFilter;
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageType: WorkshopPackageGovernanceTypeFilter;
  packages: WorkshopPackageGovernanceReadModelV2;
}>) {
  return (
    <section aria-label="已发布内容包" className="l-stack">
      <form action="/workshop/admin/packages" className="c-toolbar c-admin-filters" method="get">
        <label className="c-admin-filters__field">
          <span>内容类型</span>
          <NativeSelect defaultValue={packageType} name="packageType">
            <NativeSelectOption value="all">全部类型</NativeSelectOption>
            <NativeSelectOption value="mod">社区 MOD</NativeSelectOption>
            <NativeSelectOption value="dlc">官方 DLC</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="c-admin-filters__field">
          <span>上架状态</span>
          <NativeSelect defaultValue={deletion} name="deletion">
            <NativeSelectOption value="all">全部状态</NativeSelectOption>
            <NativeSelectOption value="active">可用</NativeSelectOption>
            <NativeSelectOption value="deleted">已下架</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="submit" variant="outline">筛选</Button>
      </form>

      {packages.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">没有符合条件的内容</p>
          <p className="c-empty__description">
            当前筛选条件下没有已发布内容，调整内容类型或上架状态再试。
          </p>
        </div>
      ) : (
        <div className="c-rowlist">
          {packages.items.map((item) => (
            <div className="c-rowlist__row" key={item.packageRecordId}>
              <div className="c-admin-row__main">
                <div className="c-admin-row__title">
                  <h3 className="c-admin-row__name c-mono">{item.packageId}</h3>
                  <Badge variant={item.packageType === 'dlc' ? 'default' : 'outline'}>
                    {packageTypeLabels[item.packageType]}
                  </Badge>
                  <Badge variant={item.availability === 'available' ? 'secondary' : 'destructive'}>
                    {item.availability === 'available' ? '可用' : '已下架'}
                  </Badge>
                </div>
                <p className="c-admin-row__id">
                  {item.ownerPublisherId === null
                    ? '平台官方内容'
                    : `发布者 ${item.ownerPublisherId}`}
                </p>
                <dl className="c-admin-facts">
                  <div className="c-admin-facts__item">
                    <dt>最新版本</dt>
                    <dd>v{item.latestRelease.version}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>发布时间</dt>
                    <dd>{formatAdministrationDateTime(item.latestRelease.publishedAt)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>版本数</dt>
                    <dd>{item.releaseCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>首次发布</dt>
                    <dd>{formatAdministrationDateTime(item.firstPublishedAt)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>状态更新时间</dt>
                    <dd>{formatAdministrationDateTime(item.availabilityUpdatedAt)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>下架时间</dt>
                    <dd>
                      {item.availability === 'withdrawn'
                        ? formatAdministrationDateTime(item.availabilityUpdatedAt)
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="c-admin-row__actions">
                <Button asChild variant="outline">
                  <WorkshopNavigationLink href={packageReleaseGovernanceRoute(item.packageRecordId)}>
                    管理版本
                  </WorkshopNavigationLink>
                </Button>
                <PackageModerationAction
                  disabled={actionsDisabled}
                  availability={item.availability}
                  availabilityRevision={item.availabilityRevision}
                  availabilityUpdatedAt={item.availabilityUpdatedAt}
                  onReadModelChanged={onReadModelChanged}
                  packageId={item.packageId}
                  packageRecordId={item.packageRecordId}
                />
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
