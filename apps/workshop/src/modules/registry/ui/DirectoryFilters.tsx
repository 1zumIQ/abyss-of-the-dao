'use client';

import type { FormEvent } from 'react';

import type { PublicDirectoryQuery } from '@/modules/registry/domain/presentation';
import type { PackageListQueryScopeV1 } from '@/modules/registry/domain/contracts';

const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: '全部类型' },
  { value: 'dlc', label: '官方 DLC' },
  { value: 'mod', label: '社区 MOD' },
] as const;

function readFormValue(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}

/**
 * Desktop directory filters. Submitting updates the URL query/type keys
 * shallowly through the owning page and re-queries the client registry
 * session; the same URL state drives the mobile chrome and pagination.
 */
export function DirectoryFilters({
  query,
  setQuery,
  setType,
}: Readonly<{
  query: PublicDirectoryQuery;
  setQuery: (query: string | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
}>) {
  const active = query.query !== null || query.type !== 'all';

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const rawQuery = readFormValue(event.currentTarget, 'query').trim();
    const typeValue = readFormValue(event.currentTarget, 'type');
    setQuery(rawQuery === '' ? null : rawQuery);
    if (DIRECTORY_TYPE_OPTIONS.some((option) => option.value === typeValue)) {
      setType(typeValue as (typeof DIRECTORY_TYPE_OPTIONS)[number]['value']);
    }
  }

  return (
    <form className="c-pub-filters" role="search" onSubmit={submit}>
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
        {DIRECTORY_TYPE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <button className="c-button" type="submit">搜索</button>
      {active ? (
        <button
          className="c-button c-button--ghost"
          type="button"
          onClick={() => {
            setQuery(null);
            setType('all');
          }}
        >
          清除
        </button>
      ) : null}
    </form>
  );
}
