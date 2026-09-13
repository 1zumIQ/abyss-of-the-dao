'use client';

import { SearchCheck } from 'lucide-react';
import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import type { useDirectoryEntrySearch } from './use-directory-entry-search';

export function DirectoryEntrySearchStatus({ search }: {
  search: Pick<ReturnType<typeof useDirectoryEntrySearch>, 'loading' | 'retrying' | 'checked' | 'total' | 'failed' | 'retry'>;
}) {
  if (!search.loading && !search.failed) return null;

  return (
    <section className="c-directory-entry-search" aria-label="条目搜索状态">
      <div className="c-directory-entry-search__heading" role="status">
        {search.loading ? <LoadingIcon /> : <SearchCheck aria-hidden="true" />}
        <span>{search.retrying ? '正在重试条目' : search.loading ? '正在检索条目' : '部分条目未能检索'}</span>
        <span className="c-directory-entry-search__count">{search.retrying ? `${search.failed} 项` : `${search.checked} / ${search.total}`}</span>
      </div>
      {search.loading && !search.retrying ? <progress className="c-directory-entry-search__progress"
        aria-label="条目检索进度" max={search.total} value={search.checked} /> : null}
      <div className="c-directory-entry-search__detail">
        <p>{search.loading ? '匹配内容会陆续显示，无需等待全部完成。'
          : `${search.failed} 项作品暂时无法读取，搜索结果可能不完整。`}</p>
        {!search.loading && search.failed > 0 ? (
          <Button type="button" variant="ghost" size="sm" onClick={search.retry}>重试失败项</Button>
        ) : null}
      </div>
    </section>
  );
}
