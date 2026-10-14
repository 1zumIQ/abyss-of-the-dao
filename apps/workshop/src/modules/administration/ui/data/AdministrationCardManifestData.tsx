'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import {
  cardManifestAdministrationRoute,
} from '@/modules/administration/routes';
import { shouldWithdrawWorkshopData } from '@/modules/client-data';

import { AdministrationPage } from '../admin-page';
import { CardManifestCatalog } from '../card-manifest-catalog';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import { useAdministrationCardManifest } from './hooks';

export function AdministrationCardManifestData({
  coreVersion,
}: Readonly<{ coreVersion?: string }>) {
  const translateCopy = useTranslations(messages);
  const state = useAdministrationCardManifest(coreVersion);
  const returnTo = cardManifestAdministrationRoute(coreVersion);

  return (
    <AdministrationPage
      lead={translateCopy("administrationcardmanifestdata.checkPublishedCardManifestsComponentEntryRelationsAndContent")}
      section="card-manifests"
      title={translateCopy("administrationcardmanifestdata.cardManifestChecks")}
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        <AdministrationStaleData
          error={state.error}
          reset={() => { void state.mutate(); }}
        >
          <CardManifestCatalog view={state.data} />
        </AdministrationStaleData>
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title={translateCopy("administrationcardmanifestdata.loadingCardManifests")}
          description={translateCopy("administrationcardmanifestdata.loadingCoreVersionsComponentRelationsAndChecksums")}
        />
      )}
    </AdministrationPage>
  );
}
