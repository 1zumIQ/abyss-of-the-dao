'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  cardManifestAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

import { shouldWithdrawWorkshopData } from '@daoyuan/workshop-client/data';

import { AdministrationPage } from '../admin-page';
import { CardManifestCatalog, CardManifestVersionPicker } from '../card-manifest-catalog';
import { AdministrationDataState } from './AdministrationDataState';
import { useAdministrationCardManifest } from './hooks';

export function CardManifestData({
  coreVersion,
}: Readonly<{ coreVersion?: string }>) {
  const translateCopy = useTranslations(messages);
  const state = useAdministrationCardManifest(coreVersion);
  const returnTo = cardManifestAdministrationRoute(coreVersion);
  // The picker joins the page head once the versions it offers have loaded.
  const view = state.data !== undefined && !shouldWithdrawWorkshopData(state.error)
    ? state.data
    : undefined;

  return (
    <AdministrationPage
      actions={view === undefined ? undefined : <CardManifestVersionPicker view={view} />}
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
