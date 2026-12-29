'use client';
import { selectMessage } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { shouldWithdrawWorkshopData, useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';
import { Sparkles } from 'lucide-react';
import { useState } from 'react';

import {
  WIKI_ADMINISTRATION_PAGE_SIZE,
  type WikiRunsQuery,
} from '@daoyuan/workshop-administration/domain';
import { wikiRunsAdministrationRoute } from '@daoyuan/workshop-administration/routes';

import type { AdministrationNoticeState } from '../actions/administration-notice';
import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { AdministrationDataState } from '../data/AdministrationDataState';
import { administrationDataKeys } from '../data/keys';
import { useWikiQueueWorks, useWikiRuns, wikiAdministrationDataKeys } from './client';
import { messages } from './messages';
import { useWikiNumber, wikiPageCaption } from './wiki-destination';
import { WikiGenerateDialog } from './WikiGenerateDialog';
import { WikiRuns } from './WikiRuns';

/** The Wiki destination's generation runs, with search, a status filter and pages. */
export function WikiRunsData({ query }: Readonly<{ query: WikiRunsQuery }>) {
  const t = useTranslations(messages);
  const number = useWikiNumber();
  const reload = useWorkshopDataReload();
  const [generateOpen, setGenerateOpen] = useState(false);
  const [started, setStarted] = useState<AdministrationNoticeState | null>(null);
  // The works to write for are read once the dialog opens.
  const works = useWikiQueueWorks(generateOpen);
  const pages = useCursorPages({
    initial: { runs: query.cursor },
    hrefFor: (cursors) => wikiRunsAdministrationRoute({ ...query, cursor: cursors.runs }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => wikiRunsAdministrationRoute({ ...query, cursor: null, search: text }),
    label: t('runs.searchLabel'),
    placeholder: t('runs.searchPlaceholder'),
    value: query.search,
  });
  const current = { ...query, cursor: pages.cursors.runs };
  const state = useWikiRuns(current);
  // A failed work read withdraws any prepared plan along with the work it was for.
  const worksFailed = generateOpen && works.error !== undefined && !shouldWithdrawWorkshopData(state.error);
  const reloadRuns = () => reload([
    wikiAdministrationDataKeys.runs(current),
    administrationDataKeys.navigation(),
  ]);

  return (
    <AdministrationPage
      actions={(
        <Button
          className="c-wiki-generate-trigger"
          onClick={() => { if (worksFailed) void works.mutate(); else setGenerateOpen(true); }}
          type="button"
          variant="outline"
        >
          <Sparkles aria-hidden="true" />{t('wiki.generate')}
        </Button>
      )}
      lead={t('wiki.lead')}
      search={search}
      section="wiki"
      title={t('wiki.title')}
    >
      <AdministrationDataState
        loadingDescription={t('runs.loadingDescription')}
        loadingTitle={t('runs.loadingTitle')}
        returnTo={wikiRunsAdministrationRoute(current)}
        state={worksFailed ? { data: state.data, error: works.error, mutate: works.mutate } : state}
      >
        {(view, actionsDisabled) => (
          <>
            <WikiRuns
              actionsDisabled={actionsDisabled}
              generationNotice={started}
              onReadModelChanged={reloadRuns}
              pager={pages.pager('runs', {
                caption: wikiPageCaption({
                  index: pages.pageIndex('runs'),
                  shown: view.items.length,
                  total: view.total,
                  range: (values) => t('runs.pageRange', values),
                  fallback: t('runs.pageCaption', { count: number(WIKI_ADMINISTRATION_PAGE_SIZE) }),
                  number,
                }),
                nextCursor: view.nextCursor,
                pending: state.isLoading,
              })}
              query={current}
              search={search}
              view={view}
            />
            {worksFailed ? null : <WikiGenerateDialog
              contextPackageId={null}
              initialScope="missing"
              onOpenChange={setGenerateOpen}
              onStarted={(count) => {
                setStarted({ tone: 'success', text: selectMessage(messages, count === 1 ? 'generate.startedOne' : 'generate.started', { count: number(count) }) });
                void reloadRuns();
              }}
              open={generateOpen}
              selection={null}
              works={works.data?.works ?? null}
            />}
          </>
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
