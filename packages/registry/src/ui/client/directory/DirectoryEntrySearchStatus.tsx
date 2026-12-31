'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { SearchCheck } from 'lucide-react';
import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { useDirectoryEntrySearch } from './use-directory-entry-search';

export function DirectoryEntrySearchStatus({ search }: {
  search: Pick<ReturnType<typeof useDirectoryEntrySearch>, 'loading' | 'retrying' | 'checked' | 'total' | 'failed' | 'failure' | 'canRetry' | 'retry'>;
}) {
  const t = useTranslations(registryMessages);
  if (!search.loading && !search.failed) return null;

  return (
    <section className="c-directory-entry-search" aria-label={t("entry_search_status")}>
      <div className="c-directory-entry-search__heading" role="status">
        {search.loading ? <LoadingIcon /> : <SearchCheck aria-hidden="true" />}
        <span>{search.retrying ? t("retrying_entries") : search.loading ? t("searching_entries") : t("some_entries_could_not_be_searched")}</span>
        <span className="c-directory-entry-search__count">{search.retrying ? t("value_items", { value1: search.failed }) : `${search.checked} / ${search.total}`}</span>
      </div>
      {search.loading && !search.retrying ? <progress className="c-directory-entry-search__progress"
        aria-label={t("entry_search_progress")} max={search.total} value={search.checked} /> : null}
      <div className="c-directory-entry-search__detail">
        <p>{search.loading ? t("matching_content_appears_as_it_is_found_you_do_not_need_to_wait_for_ev")
          : t("value_packages_are_temporarily_unavailable_search_results_may_be_incom", { value1: search.failed })}</p>
        {!search.loading && search.canRetry ? (
          <Button type="button" variant="ghost" size="sm" onClick={search.retry}>{t("retry_failed_items")}</Button>
        ) : null}
      </div>
      {!search.loading && search.failure ? <FailureDetails {...search.failure} line /> : null}
    </section>
  );
}
