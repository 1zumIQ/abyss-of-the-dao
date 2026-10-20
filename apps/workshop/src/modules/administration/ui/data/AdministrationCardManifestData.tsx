'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import {
  cardManifestAdministrationRoute,
} from '@/modules/administration/routes';

import { AdministrationPage } from '../admin-page';
import { CardManifestCatalog } from '../card-manifest-catalog';
import { AdministrationDataState } from './AdministrationDataState';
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
      <AdministrationDataState
        loadingDescription={translateCopy("administrationcardmanifestdata.loadingCoreVersionsComponentRelationsAndChecksums")}
        loadingTitle={translateCopy("administrationcardmanifestdata.loadingCardManifests")}
        returnTo={returnTo}
        state={state}
      >
        {(view) => <CardManifestCatalog view={view} />}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
