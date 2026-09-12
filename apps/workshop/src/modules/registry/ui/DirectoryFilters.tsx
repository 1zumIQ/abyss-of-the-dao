'use client';

import Link from 'next/link';
import { Boxes, SlidersHorizontal } from 'lucide-react';
import type { PublicDirectoryQuery } from '@/modules/registry/domain/presentation';
import type { PackageListQueryScopeV1 } from '@/modules/registry/domain/contracts';
import { WORKSHOP_PACKAGE_TAG_DEFINITIONS, type WorkshopPackageTagId } from '@/modules/content/domain/package-tags';

const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: '全部类型' },
  { value: 'dlc', label: '官方 DLC' },
  { value: 'mod', label: '社区 MOD' },
] as const;

export function DirectoryFilters({ query, setQuery, setTag, setType, title = '公开目录' }: Readonly<{
  title?: string;
  query: PublicDirectoryQuery;
  setQuery: (query: string | null) => void;
  setTag: (tag: WorkshopPackageTagId | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
}>) {
  const active = query.query !== null || query.type !== 'all' || query.tag !== null;
  return (
    <aside className="c-directory-sidebar c-grid-reflow-sidebar" id="workshop-directory-sidebar" aria-label="目录筛选">
      <div className="c-directory-sidebar__intro">
        <Boxes aria-hidden="true" />
        <h2>{title}</h2>
        <p>官方 DLC 与社区 MOD</p>
      </div>
      <fieldset className="c-directory-sidebar__group">
        <legend>内容类型</legend>
        {DIRECTORY_TYPE_OPTIONS.map(({ value, label }) => (
          <label className="c-directory-sidebar__option" key={value}>
            <input type="radio" name="directory-type" value={value} checked={query.type === value}
              onChange={() => setType(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="c-directory-sidebar__group">
        <legend>主题标签</legend>
        {[{ id: null, label: '全部主题' }, ...WORKSHOP_PACKAGE_TAG_DEFINITIONS].map(({ id, label }) => (
          <label className="c-directory-sidebar__option" key={id ?? 'all'}>
            <input type="radio" name="directory-tag" value={id ?? ''} checked={query.tag === id}
              onChange={() => setTag(id)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {active ? <button type="button" className="c-directory-sidebar__reset" onClick={() => {
        setQuery(null); setType('all'); setTag(null);
      }}><SlidersHorizontal aria-hidden="true" />清除筛选</button> : null}
      <nav className="c-directory-sidebar__links" aria-label="工坊快捷入口">
        <Link href="/workshop/configurations">本地预览 <span aria-hidden="true">↗</span></Link>
        <Link href="/workshop/dashboard">创作中心 <span aria-hidden="true">↗</span></Link>
      </nav>
    </aside>
  );
}
