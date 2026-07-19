import Link from 'next/link';

import type { PublicDirectoryQuery } from '@/modules/registry/domain';

export interface DirectoryFiltersProps {
  query: PublicDirectoryQuery;
}

export function DirectoryFilters({ query }: DirectoryFiltersProps) {
  const active = query.query !== null || query.type !== 'all';

  return (
    <form className="c-directory-filters" action="/workshop" method="get" role="search">
      <div className="c-directory-filters__field">
        <label htmlFor="workshop-query">搜索公开内容</label>
        <input
          className="c-registry-input"
          id="workshop-query"
          name="query"
          type="search"
          defaultValue={query.query ?? ''}
          maxLength={256}
          placeholder="标题、简介、包 ID 或作者"
        />
      </div>
      <div className="c-directory-filters__field c-directory-filters__field--type">
        <label htmlFor="workshop-type">内容类型</label>
        <select
          className="c-registry-select"
          id="workshop-type"
          name="type"
          defaultValue={query.type}
        >
          <option value="all">全部类型</option>
          <option value="dlc">官方 DLC</option>
          <option value="mod">社区 MOD</option>
        </select>
      </div>
      <div className="c-directory-filters__actions">
        <button className="c-registry-action" type="submit">筛选</button>
        {active ? (
          <Link
            className="c-registry-action c-registry-action--ghost"
            href="/workshop"
          >
            清除
          </Link>
        ) : null}
      </div>
    </form>
  );
}
