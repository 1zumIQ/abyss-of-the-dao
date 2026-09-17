'use client';

import { Suspense, useRef, useState, type FormEventHandler } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import Form from 'next/form';
import type { Route } from 'next';
import { X } from 'lucide-react';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { DIRECTORY_SEARCH_MODES, useDirectorySearchMode, type DirectorySearchMode } from './use-directory-search-mode';

function SearchForm({ value = '', type, tag, onSubmit, action = '/workshop', searchMode, onSearchModeChange, onClearFilters }: Readonly<{
  searchMode?: DirectorySearchMode;
  onSearchModeChange?(mode: DirectorySearchMode): void;
  action?: Route;
  value?: string;
  type?: string | null;
  tag?: string | null;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  /** 存在 tag/query 筛选时显示,点击一并清空(仅目录页接线)。 */
  onClearFilters?: () => void;
}>) {
  const [localMode, setLocalMode] = useState<DirectorySearchMode>('brief');
  const mode = searchMode ?? localMode;
  const inputRef = useRef<HTMLInputElement>(null);
  const hasFilters = tag != null || value !== '';
  return (
    <Form action={action} prefetch={false} role="search" className="c-topbar__search" onSubmit={onSubmit}>
      <SearchModeSwitch value={mode} onValueChange={onSearchModeChange ?? setLocalMode} options={DIRECTORY_SEARCH_MODES} />
      <input key={value} ref={inputRef} type="search" name="query" maxLength={256}
        aria-label="搜索公开内容" placeholder={mode === 'brief' ? '搜索标题、简介或作者' : '搜索标题、简介、作者及条目'} defaultValue={value} />
      {onClearFilters && hasFilters ? (
        <button type="button" className="c-topbar__search-clear" aria-label="清空筛选" title="清空筛选"
          onClick={() => {
            onClearFilters();
            // key 变化会重挂载输入框,rAF 落在新节点上,焦点留在搜索栏里。
            requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
          }}>
          <X aria-hidden="true" />
        </button>
      ) : null}
      <input type="hidden" name="searchMode" value={mode} />
      {type ? <input type="hidden" name="type" value={type} /> : null}
      {tag ? <input type="hidden" name="tag" value={tag} /> : null}
    </Form>
  );
}

/** The directory owns decoding; the header only edits its public URL keys. */
function DirectorySearch({ action }: { action: Route }) {
  const { searchMode, setSearchMode } = useDirectorySearchMode();
  const [query, setQuery] = useQueryStates({
    query: parseAsString,
    cursor: parseAsString,
    type: parseAsString,
    tag: parseAsString,
  }, { shallow: true, history: 'replace' });

  return (
    <SearchForm action={action} searchMode={searchMode} onSearchModeChange={setSearchMode} value={query.query ?? ''} type={query.type} tag={query.tag} onSubmit={(event) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get('query');
      void setQuery({ query: typeof value === 'string' ? value.trim() || null : null, cursor: null });
    }} onClearFilters={() => {
      void setQuery({ query: null, tag: null, cursor: null });
    }} />
  );
}

export function WorkshopHeaderSearch({ directory, action = '/workshop' }: { directory: boolean; action?: Route }) {
  return directory
    ? <Suspense fallback={<SearchForm action={action} />}><DirectorySearch action={action} /></Suspense>
    : <SearchForm />;
}
