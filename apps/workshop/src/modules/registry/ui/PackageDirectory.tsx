import type { PublicPackageListItemV1 } from '@/modules/registry/domain';

import { PackageCard } from './PackageCard';

export interface PackageDirectoryProps {
  items: readonly PublicPackageListItemV1[];
  hasActiveFilters?: boolean;
}

export function PackageDirectory({
  items,
  hasActiveFilters = false,
}: PackageDirectoryProps) {
  if (items.length === 0) {
    return (
      <section className="c-registry-empty">
        <span aria-hidden="true">◇</span>
        <h2>{hasActiveFilters ? '没有找到匹配的内容' : '公开目录尚无内容'}</h2>
        <p>
          {hasActiveFilters
            ? '试试缩短关键词，或查看全部 DLC 与 MOD。'
            : '首个通过审核并完成发布的版本会出现在这里。'}
        </p>
      </section>
    );
  }

  return (
    <section className="c-package-grid" aria-label="Workshop 公开内容">
      {items.map((item) => <PackageCard item={item} key={item.packageId} />)}
    </section>
  );
}
