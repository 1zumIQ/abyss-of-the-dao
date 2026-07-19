import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import Link from 'next/link';
import type { Route } from 'next';

import type {
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceReadModelV1,
  WorkshopPackageGovernanceTypeFilter,
} from '@/modules/moderation/domain';

import { PackageModerationAction } from './actions/package-moderation-action';
import { formatAdministrationDateTime } from './format';
import styles from './administration.module.css';

const packageTypeLabels = Object.freeze({
  dlc: '官方 DLC',
  mod: '社区 MOD',
});

export function PackageGovernance({
  deletion,
  nextHref,
  packageType,
  packages,
}: Readonly<{
  deletion: WorkshopPackageGovernanceDeletionFilter;
  nextHref: Route | null;
  packageType: WorkshopPackageGovernanceTypeFilter;
  packages: WorkshopPackageGovernanceReadModelV1;
}>) {
  return (
    <section aria-labelledby="package-governance-title" className={styles.cAdministrationPanel}>
      <div className={styles.cAdministrationPanelHeader}>
        <div>
          <h2 id="package-governance-title">已发布内容包</h2>
          <p>MOD 与 DLC 使用同一治理边界；列表保留已下架内容并提供当前 CAS 时间。</p>
        </div>
        <form action="/workshop/admin/packages" className={styles.cAdministrationFilters} method="get">
          <label>
            <span>内容类型</span>
            <NativeSelect defaultValue={packageType} name="packageType">
              <NativeSelectOption value="all">全部类型</NativeSelectOption>
              <NativeSelectOption value="mod">社区 MOD</NativeSelectOption>
              <NativeSelectOption value="dlc">官方 DLC</NativeSelectOption>
            </NativeSelect>
          </label>
          <label>
            <span>公开状态</span>
            <NativeSelect defaultValue={deletion} name="deletion">
              <NativeSelectOption value="all">全部状态</NativeSelectOption>
              <NativeSelectOption value="active">公开</NativeSelectOption>
              <NativeSelectOption value="deleted">已下架</NativeSelectOption>
            </NativeSelect>
          </label>
          <Button type="submit" variant="outline">筛选</Button>
        </form>
      </div>

      {packages.items.length === 0 ? (
        <div className={styles.cAdministrationEmpty}>当前筛选条件下没有已发布内容。</div>
      ) : (
        <ul className={styles.cPackageGovernanceList}>
          {packages.items.map((item) => (
            <li key={item.packageRecordId}>
              <div className={styles.cPackageGovernanceHeader}>
                <div>
                  <h3>{item.packageId}</h3>
                  <p>
                    {item.ownerPublisherId === null
                      ? '平台官方内容'
                      : `发布者 ${item.ownerPublisherId}`}
                  </p>
                </div>
                <div className={styles.cAdministrationBadges}>
                  <Badge variant={item.packageType === 'dlc' ? 'default' : 'outline'}>
                    {packageTypeLabels[item.packageType]}
                  </Badge>
                  <Badge variant={item.deletedAt === null ? 'secondary' : 'destructive'}>
                    {item.deletedAt === null ? '公开' : '已下架'}
                  </Badge>
                </div>
              </div>
              <dl className={styles.cPublisherFactsLarge}>
                <div>
                  <dt>最新 Release</dt>
                  <dd>v{item.latestRelease.version}</dd>
                </div>
                <div>
                  <dt>发布时间</dt>
                  <dd>{formatAdministrationDateTime(item.latestRelease.publishedAt)}</dd>
                </div>
                <div><dt>Release 数</dt><dd>{item.releaseCount}</dd></div>
                <div>
                  <dt>首次发布</dt>
                  <dd>{formatAdministrationDateTime(item.firstPublishedAt)}</dd>
                </div>
                <div>
                  <dt>治理状态更新</dt>
                  <dd>{formatAdministrationDateTime(item.updatedAt)}</dd>
                </div>
                <div>
                  <dt>下架时间</dt>
                  <dd>{item.deletedAt ? formatAdministrationDateTime(item.deletedAt) : '—'}</dd>
                </div>
              </dl>
              <PackageModerationAction
                deletedAt={item.deletedAt}
                expectedUpdatedAt={item.updatedAt}
                packageRecordId={item.packageRecordId}
              />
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
