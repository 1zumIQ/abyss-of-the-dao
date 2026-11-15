'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import type { WikiRunsQuery } from '@daoyuan/workshop-governance/administration/domain';
import { wikiRunsAdministrationRoute } from '@daoyuan/workshop-governance/administration/routes';

import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { AdministrationDataState } from '../data/AdministrationDataState';
import { administrationDataKeys } from '../data/keys';
import { useWikiRuns, wikiAdministrationDataKeys } from './client';
import { messages } from './messages';
import { WikiRuns } from './WikiRuns';

/** The Wiki destination's generation runs, with search, a status filter and pages. */
export function WikiRunsData({ query }: Readonly<{ query: WikiRunsQuery }>) {
  const t = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const pages = useCursorPages({
    initial: { runs: query.cursor },
    hrefFor: (cursors) => wikiRunsAdministrationRoute({ ...query, cursor: cursors.runs }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => wikiRunsAdministrationRoute({ status: query.status, search: text }),
    label: t('runs.searchLabel'),
    placeholder: t('runs.searchPlaceholder'),
    value: query.search,
  });
  const current = { ...query, cursor: pages.cursors.runs };
  const state = useWikiRuns(current);

  return (
    <AdministrationPage
      lead={t('wiki.lead')}
      search={search}
      section="wiki"
      title={t('wiki.title')}
    >
      <AdministrationDataState
        loadingDescription={t('runs.loadingDescription')}
        loadingTitle={t('runs.loadingTitle')}
        returnTo={wikiRunsAdministrationRoute(current)}
        state={state}
      >
        {(view, actionsDisabled) => (
          <WikiRuns
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload([
              wikiAdministrationDataKeys.runs(current),
              administrationDataKeys.navigation(),
            ])}
            pager={pages.pager('runs', {
              caption: t('runs.pageCaption', { count: 50 }),
              nextCursor: view.nextCursor,
              pending: state.isLoading,
            })}
            query={current}
            search={search}
            view={view}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
