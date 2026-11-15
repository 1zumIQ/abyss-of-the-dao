'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';
import { Sparkles } from 'lucide-react';
import { useState } from 'react';

import type { WikiQueueQuery } from '@daoyuan/workshop-governance/administration/domain';
import { wikiAdministrationRoute } from '@daoyuan/workshop-governance/administration/routes';

import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { AdministrationDataState } from '../data/AdministrationDataState';
import { administrationDataKeys } from '../data/keys';
import { useWikiQueue, wikiAdministrationDataKeys } from './client';
import { messages } from './messages';
import { WikiQueue } from './WikiQueue';

/** The Wiki destination: every work's entries in queues, with search, filters, pages and bulk actions. */
export function WikiQueueData({ query }: Readonly<{ query: WikiQueueQuery }>) {
  const t = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const [generateOpen, setGenerateOpen] = useState(false);
  const filter = {
    queue: query.queue,
    search: query.search,
    packageRecordId: query.packageRecordId,
    kind: query.kind,
    model: query.model,
  };
  const pages = useCursorPages({
    initial: { entries: query.cursor },
    hrefFor: (cursors) => wikiAdministrationRoute({ ...filter, cursor: cursors.entries }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => wikiAdministrationRoute({ ...filter, search: text }),
    label: t('queue.searchLabel'),
    placeholder: t('queue.searchPlaceholder'),
    value: query.search,
  });
  const current = { ...query, cursor: pages.cursors.entries };
  const state = useWikiQueue(current);

  return (
    <AdministrationPage
      actions={(
        <Button onClick={() => setGenerateOpen(true)} type="button" variant="outline">
          <Sparkles aria-hidden="true" />{t('wiki.generate')}
        </Button>
      )}
      lead={t('wiki.lead')}
      search={search}
      section="wiki"
      title={t('wiki.title')}
    >
      <AdministrationDataState
        loadingDescription={t('queue.loadingDescription')}
        loadingTitle={t('queue.loadingTitle')}
        returnTo={wikiAdministrationRoute(current)}
        state={state}
      >
        {(view, actionsDisabled) => (
          <WikiQueue
            actionsDisabled={actionsDisabled}
            generateOpen={generateOpen}
            onGenerateOpenChange={setGenerateOpen}
            onReadModelChanged={() => reload([
              wikiAdministrationDataKeys.queue(current),
              administrationDataKeys.navigation(),
            ])}
            pager={pages.pager('entries', {
              caption: t('queue.pageCaption', { count: 50 }),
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
