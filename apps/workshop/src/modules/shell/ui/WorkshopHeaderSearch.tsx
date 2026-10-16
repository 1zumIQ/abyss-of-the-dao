'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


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
  /** Visible for tag/query filters; clears both when selected. Wired only on directory pages. */
  onClearFilters?: () => void;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const [localMode, setLocalMode] = useState<DirectorySearchMode>('brief');
  const mode = searchMode ?? localMode;
  const inputRef = useRef<HTMLInputElement>(null);
  const hasFilters = tag != null || value !== '';
  return (
    <Form action={action} prefetch={false} role="search" className="c-topbar__search" onSubmit={onSubmit}>
      <SearchModeSwitch value={mode} onValueChange={onSearchModeChange ?? setLocalMode} options={getDirectorySearchModes(locale)} />
      <input key={value} ref={inputRef} type="search" name="query" maxLength={256}
        aria-label={translateCopy("searchform.searchPublicContent")} placeholder={mode === 'brief' ? translateCopy("searchform.searchTitlesDescriptionsOrAuthors") : translateCopy("searchform.searchTitlesDescriptionsAuthorsAndEntries")} defaultValue={value} />
      {onClearFilters && hasFilters ? (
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
      void setQuery({ query: null, tag: null, cursor: null });
    }} />
  );
}

export function WorkshopHeaderSearch({ directory, action = publicPageRoute('/workshop') }: { directory: boolean; action?: Route }) {
  return directory
    ? <Suspense fallback={<SearchForm action={action} />}><DirectorySearch action={action} /></Suspense>
    : <SearchForm />;
}
