'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { shouldWithdrawWorkshopData, useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import type { WikiPackageEntriesFilter } from '@daoyuan/workshop-governance/administration/domain';
import {
  packageGovernanceRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { AdministrationDataState, isAdministrationRecordMissing } from '../data/AdministrationDataState';
import { messages as dataMessages } from '../data/messages';
import { PackageWikiEntries } from './PackageWikiEntries';
import { useWikiPackageEntries, wikiAdministrationDataKeys } from './client';
import { messages } from './messages';

/** A work's Wiki entries tab: the work's head, then its entries with their search and filters. */
export function PackageWikiEntriesData({
  packageRecordId,
  query,
}: Readonly<{ packageRecordId: string; query: WikiPackageEntriesFilter }>) {
  const t = useTranslations(messages);
  const dataCopy = useTranslations(dataMessages);
  const reload = useWorkshopDataReload();
  const search = useAdministrationSearch({
    hrefFor: (text) => wikiPackageAdministrationRoute(packageRecordId, { ...query, search: text }),
    label: t('packages.searchLabel'),
    placeholder: t('packages.searchPlaceholder'),
    value: query.search,
  });
  const state = useWikiPackageEntries(packageRecordId);
  // The loaded work heads its own page; until then, and in place of a failure, the page head
  // names the tab.
  const work = state.data !== undefined && !shouldWithdrawWorkshopData(state.error)
    ? state.data.package
    : undefined;

  return (
    <AdministrationPage
      entityHead={work !== undefined || isAdministrationRecordMissing(state.error)}
      lead={t('packages.lead')}
      search={search}
      section="packages"
      title={work?.title ?? t('packages.title')}
    >
      <AdministrationDataState
        loadingDescription={t('packages.loadingDescription')}
        loadingTitle={t('packages.loadingTitle')}
        missing={{
          title: dataCopy('administrationmissing.workTitle'),
          requested: packageRecordId,
          back: {
            href: packageGovernanceRoute(),
            label: dataCopy('administrationmissing.backToWorks'),
            list: dataCopy('administrationmissing.works'),
          },
        }}
        returnTo={wikiPackageAdministrationRoute(packageRecordId, query)}
        state={state}
      >
        {(view, actionsDisabled) => (
          <PackageWikiEntries
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload([wikiAdministrationDataKeys.packageEntries(packageRecordId)])}
            query={query}
            search={search}
            view={view}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
