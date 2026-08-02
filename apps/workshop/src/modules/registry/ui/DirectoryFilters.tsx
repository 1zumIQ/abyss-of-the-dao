import Form from 'next/form';
import Link from 'next/link';

import type { PublicDirectoryQuery } from '@/modules/registry/domain/presentation';

export interface DirectoryFiltersProps {
  query: PublicDirectoryQuery;
}

export function DirectoryFilters({ query }: DirectoryFiltersProps) {
  const active = query.query !== null || query.type !== 'all';

  return (
    <Form className="c-pub-filters" action="/workshop" role="search">
      <div className="c-pub-filters__search">
        <label className="sr-only" htmlFor="workshop-query">搜索公开内容</label>
        <input
          className="c-input"
          id="workshop-query"
          name="query"
          type="search"
          defaultValue={query.query ?? ''}
          maxLength={256}
          placeholder="搜索标题、简介或作者"
        />
      </div>
      <label className="sr-only" htmlFor="workshop-type">内容类型</label>
      <select
        className="c-select"
        id="workshop-type"
        name="type"
        defaultValue={query.type}
      >
        <option value="all">全部类型</option>
        <option value="dlc">官方 DLC</option>
        <option value="mod">社区 MOD</option>
      </select>
      <button className="c-button" type="submit">搜索</button>
      {active ? (
        <Link className="c-button c-button--ghost" href="/workshop">清除</Link>
      ) : null}
    </Form>
  );
}
