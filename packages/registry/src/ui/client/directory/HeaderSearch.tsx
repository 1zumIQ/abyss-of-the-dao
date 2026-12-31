'use client';

import { MAX_REGISTRY_SEARCH_QUERY_CHARS } from '@daoyuan/registry/domain/search-limits';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { useTranslations, useLocale, useLocalizedHref } from '@daoyuan/i18n/react';
import { messages } from './search-messages';


import { Suspense, useRef, useState, type FormEventHandler } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import Form from 'next/form';
import type { Route } from 'next';
import { X } from 'lucide-react';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { getDirectorySearchModes, useDirectorySearchMode, type DirectorySearchMode } from './use-directory-search-mode';

function SearchForm({ value = '', type, tag, onSubmit, action = publicPageRoute('/workshop'), searchMode, onSearchModeChange, onClearFilters }: Readonly<{
  searchMode?: DirectorySearchMode;
  onSearchModeChange?(mode: DirectorySearchMode): void;
  action?: Route;
  value?: string;
  type?: string | null;
  tag?: string | null;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  /** Visible while the field holds a query; clears the query only, the theme keeps its own chip. Directory pages only. */
  onClearFilters?: () => void;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const [localMode, setLocalMode] = useState<DirectorySearchMode>('brief');
  const mode = searchMode ?? localMode;
  const inputRef = useRef<HTMLInputElement>(null);
  const hasQuery = value !== '';
  return (
    <Form action={useLocalizedHref(action) as Route} prefetch={false} role="search" className="c-topbar__search" onSubmit={onSubmit}>
      <SearchModeSwitch value={mode} onValueChange={onSearchModeChange ?? setLocalMode} options={getDirectorySearchModes(locale)} />
      <input key={value} ref={inputRef} type="search" name="query" {...codePointLimit(MAX_REGISTRY_SEARCH_QUERY_CHARS)}
        aria-label={translateCopy("searchform.searchPublicContent")} placeholder={mode === 'brief' ? translateCopy("searchform.searchTitlesDescriptionsOrAuthors") : translateCopy("searchform.searchTitlesDescriptionsAuthorsAndEntries")} defaultValue={value} />
      {onClearFilters && hasQuery ? (
        <button type="button" className="c-topbar__search-clear" aria-label={translateCopy("searchform.clearFilters")} title={translateCopy("searchform.clearFilters")}
          onClick={() => {
            onClearFilters();
            // A key change remounts the input. requestAnimationFrame focuses the new node so focus stays in search.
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
      void setQuery({ query: null, cursor: null });
    }} />
  );
}

export function HeaderSearch({ directory, action = publicPageRoute('/workshop') }: { directory: boolean; action?: Route }) {
  // A missing publisher's 404 renders outside its page's `force-static`, so reading the URL there needs a fallback.
  return directory
    ? <Suspense fallback={<SearchForm action={action} />}><DirectorySearch action={action} /></Suspense>
    : <SearchForm />;
}
