'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { useSWRConfig } from 'swr';

import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-governance/administration/domain';
import { cleanupAdministrationRoute } from '@daoyuan/workshop-governance/administration/routes';
import { shouldWithdrawWorkshopData } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import {
  CleanupLaneSummary,
  PrivateObjectCleanupSection,
  PublicationCleanupSection,
  ScriptReviewReportCleanupSection,
  UploadCleanupSection,
} from '../cleanup-administration';
import {
  AdministrationDataFailure,
  AdministrationDataState,
} from './AdministrationDataState';
import {
  useAdministrationPrivateObjectCleanup,
  useAdministrationPublicationCleanup,
  useAdministrationScriptReviewReportCleanup,
  useAdministrationUploadCleanup,
} from './hooks';
import { administrationDataInvalidations } from './keys';

export type CleanupAdministrationQueries = Readonly<{
  uploads: ListWorkshopUploadCleanupQueryV1;
  privateObjects: ListWorkshopPrivateObjectCleanupQueryV1;
  publications: ListWorkshopPublicationCleanupQueryV1;
  scriptReviewReports: ListWorkshopScriptReviewReportCleanupQueryV1;
}>;

export function CleanupData({
  queries,
}: Readonly<{ queries: CleanupAdministrationQueries }>) {
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const pages = useCursorPages({
    initial: {
      uploads: queries.uploads.cursor ?? null,
      privateObjects: queries.privateObjects.cursor ?? null,
      publications: queries.publications.cursor ?? null,
      scriptReviewReports: queries.scriptReviewReports.cursor ?? null,
    },
    hrefFor: (cursors) => cleanupAdministrationRoute({
      uploadCursor: cursors.uploads,
      privateObjectCursor: cursors.privateObjects,
      publicationCursor: cursors.publications,
      scriptReviewReportCursor: cursors.scriptReviewReports,
    }),
  });
  const currentQueries: CleanupAdministrationQueries = {
    uploads: { ...queries.uploads, cursor: pages.cursors.uploads },
    privateObjects: {
      ...queries.privateObjects,
      cursor: pages.cursors.privateObjects,
    },
    publications: {
      ...queries.publications,
      cursor: pages.cursors.publications,
    },
    scriptReviewReports: {
      ...queries.scriptReviewReports,
      cursor: pages.cursors.scriptReviewReports,
    },
  };
  const uploads = useAdministrationUploadCleanup(currentQueries.uploads);
  const privateObjects = useAdministrationPrivateObjectCleanup(
    currentQueries.privateObjects,
  );
  const publications = useAdministrationPublicationCleanup(
    currentQueries.publications,
  );
  const scriptReviewReports = useAdministrationScriptReviewReportCleanup(
    currentQueries.scriptReviewReports,
  );
  const routeQuery = {
    uploadCursor: pages.cursors.uploads,
    privateObjectCursor: pages.cursors.privateObjects,
    publicationCursor: pages.cursors.publications,
    scriptReviewReportCursor: pages.cursors.scriptReviewReports,
  };
  const returnTo = cleanupAdministrationRoute(routeQuery);
  // Lanes share one session and role, so an access failure withdraws the whole page once.
  const withdrawal = [
    uploads.error,
    privateObjects.error,
    publications.error,
    scriptReviewReports.error,
  ].find(shouldWithdrawWorkshopData);

  return (
    <AdministrationPage
      lead={translateCopy("administrationcleanupdata.viewLongRunningCleanupItemsWithNoActiveTask")}
      section="cleanup"
      title={translateCopy("administrationcleanupdata.cleanupIssues")}
    >
      {withdrawal ? (
        <AdministrationDataFailure
          error={withdrawal}
          reset={() => {
            void uploads.mutate();
            void privateObjects.mutate();
            void publications.mutate();
            void scriptReviewReports.mutate();
          }}
          returnTo={returnTo}
        />
      ) : (
        <div className="l-stack l-stack--lg">
          <CleanupLaneSummary
            lanes={{
              uploads: uploads.data,
              privateObjects: privateObjects.data,
              publications: publications.data,
              scriptReviewReports: scriptReviewReports.data,
            }}
          />

          <AdministrationDataState
            loadingDescription={translateCopy("administrationcleanupdata.loadingStalledUploadCleanup")}
            loadingShape="lane"
            loadingTitle={translateCopy("administrationcleanupdata.loadingExpiredUploadCleanup")}
            returnTo={returnTo}
            state={uploads}
          >
            {(data, actionsDisabled) => (
              <UploadCleanupSection
                actionsDisabled={actionsDisabled}
                items={data.items}
                onReadModelChanged={() => Promise.all(
                  administrationDataInvalidations.uploadCleanupChanged(
                    currentQueries.uploads,
                  ).map((key) => mutate(key)),
                )}
                pager={pages.pager('uploads', {
                  nextCursor: data.nextCursor,
                  pending: uploads.isLoading,
                })}
              />
            )}
          </AdministrationDataState>

          <AdministrationDataState
            loadingDescription={translateCopy("administrationcleanupdata.loadingStalledPrivateAssetReclamation")}
            loadingShape="lane"
            loadingTitle={translateCopy("administrationcleanupdata.loadingPrivateAssetReclamation")}
            returnTo={returnTo}
            state={privateObjects}
          >
            {(data, actionsDisabled) => (
              <PrivateObjectCleanupSection
                actionsDisabled={actionsDisabled}
                items={data.items}
                onReadModelChanged={() => Promise.all(
                  administrationDataInvalidations.privateObjectCleanupChanged(
                    currentQueries.privateObjects,
                  ).map((key) => mutate(key)),
                )}
                pager={pages.pager('privateObjects', {
                  nextCursor: data.nextCursor,
                  pending: privateObjects.isLoading,
                })}
              />
            )}
          </AdministrationDataState>

          <AdministrationDataState
            loadingDescription={translateCopy("administrationcleanupdata.loadingStalledPublicationAssetCleanup")}
            loadingShape="lane"
            loadingTitle={translateCopy("administrationcleanupdata.loadingPublicationAssetCleanup")}
            returnTo={returnTo}
            state={publications}
          >
            {(data, actionsDisabled) => (
              <PublicationCleanupSection
                actionsDisabled={actionsDisabled}
                items={data.items}
                onReadModelChanged={() => Promise.all(
                  administrationDataInvalidations.publicationCleanupChanged(
                    currentQueries.publications,
                  ).map((key) => mutate(key)),
                )}
                pager={pages.pager('publications', {
                  nextCursor: data.nextCursor,
                  pending: publications.isLoading,
                })}
              />
            )}
          </AdministrationDataState>

          <AdministrationDataState
            loadingDescription={translateCopy("administrationcleanupdata.loadingStalledScriptReviewReportCleanup")}
            loadingShape="lane"
            loadingTitle={translateCopy("administrationcleanupdata.loadingScriptReviewReportCleanup")}
            returnTo={returnTo}
            state={scriptReviewReports}
          >
            {(data, actionsDisabled) => (
              <ScriptReviewReportCleanupSection
                actionsDisabled={actionsDisabled}
                items={data.items}
                onReadModelChanged={() => Promise.all(
                  administrationDataInvalidations.scriptReviewReportCleanupChanged(
                    currentQueries.scriptReviewReports,
                  ).map((key) => mutate(key)),
                )}
                pager={pages.pager('scriptReviewReports', {
                  nextCursor: data.nextCursor,
                  pending: scriptReviewReports.isLoading,
                })}
              />
            )}
          </AdministrationDataState>
        </div>
      )}
    </AdministrationPage>
  );
}
