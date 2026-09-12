'use client';

import { Search } from 'lucide-react';
import { Suspense, type FormEventHandler } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';

function SearchForm({ value = '', type, tag, onSubmit, action = '/workshop' }: Readonly<{
  action?: string;
  value?: string;
  type?: string | null;
  tag?: string | null;
  onSubmit?: FormEventHandler<HTMLFormElement>;
}>) {
  return (
    <form action={action} role="search" className="c-topbar__search" onSubmit={onSubmit}>
      <Search aria-hidden="true" />
      <input key={value} type="search" name="query" maxLength={256}
        aria-label="搜索公开内容" placeholder="搜索作品、作者或条目名称、关键词" defaultValue={value} />
      {type ? <input type="hidden" name="type" value={type} /> : null}
      {tag ? <input type="hidden" name="tag" value={tag} /> : null}
    </form>
  );
}

/** The directory owns decoding; the header only edits its public URL keys. */
function DirectorySearch({ action }: { action: string }) {
  const [query, setQuery] = useQueryStates({
    query: parseAsString,
    cursor: parseAsString,
    type: parseAsString,
    tag: parseAsString,
  }, { shallow: true, history: 'replace' });

  return (
    <SearchForm action={action} value={query.query ?? ''} type={query.type} tag={query.tag} onSubmit={(event) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get('query');
      void setQuery({ query: typeof value === 'string' ? value.trim() || null : null, cursor: null });
    }} />
  );
}

export function WorkshopHeaderSearch({ directory, action = '/workshop' }: { directory: boolean; action?: string }) {
  return directory
    ? <Suspense fallback={<SearchForm action={action} />}><DirectorySearch action={action} /></Suspense>
    : <SearchForm />;
}
