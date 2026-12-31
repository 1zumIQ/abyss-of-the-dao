'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ReactNode } from 'react';
import { messages } from './messages';



import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-administration/domain';
import { cleanupAdministrationRoute } from '@daoyuan/workshop-administration/routes';
import { shouldWithdrawWorkshopData, useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import {
  CLEANUP_LANES,
  CleanupLaneSummary,
  PrivateObjectCleanupSection,
  PublicationCleanupSection,
  ScriptReviewReportCleanupSection,
  UploadCleanupSection,
  type CleanupLane,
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
import { administrationDataKeys } from './keys';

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
  const reload = useWorkshopDataReload();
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

  // Stalled lanes follow the summary in its order as panels; clear lanes fold to one line each,
  // together at the end. A lane still loading, failing or paged keeps its place among the panels.
  const laneStates = { uploads, publications, privateObjects, scriptReviewReports };
  const clear = (lane: CleanupLane) => {
    const state = laneStates[lane];
    return state.data !== undefined
      && state.error === undefined
      && state.data.items.length === 0
      && state.data.nextCursor === null
      && pages.cursors[lane] === null;
  };
  const sections: Readonly<Record<CleanupLane, ReactNode>> = {
    uploads: (
      <AdministrationDataState
        key="uploads"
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
            onReadModelChanged={() => reload([administrationDataKeys.uploadCleanup(currentQueries.uploads)])}
            pager={pages.pager('uploads', {
              nextCursor: data.nextCursor,
              pending: uploads.isLoading,
            })}
          />
        )}
      </AdministrationDataState>
    ),
    publications: (
      <AdministrationDataState
        key="publications"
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
            onReadModelChanged={() => reload([administrationDataKeys.publicationCleanup(currentQueries.publications)])}
            pager={pages.pager('publications', {
              nextCursor: data.nextCursor,
              pending: publications.isLoading,
            })}
          />
        )}
      </AdministrationDataState>
    ),
    privateObjects: (
      <AdministrationDataState
        key="privateObjects"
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
            onReadModelChanged={() => reload([administrationDataKeys.privateObjectCleanup(currentQueries.privateObjects)])}
            pager={pages.pager('privateObjects', {
              nextCursor: data.nextCursor,
              pending: privateObjects.isLoading,
            })}
          />
        )}
      </AdministrationDataState>
    ),
    scriptReviewReports: (
      <AdministrationDataState
        key="scriptReviewReports"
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
            onReadModelChanged={() => reload([administrationDataKeys.scriptReviewReportCleanup(currentQueries.scriptReviewReports)])}
            pager={pages.pager('scriptReviewReports', {
              nextCursor: data.nextCursor,
              pending: scriptReviewReports.isLoading,
            })}
          />
        )}
      </AdministrationDataState>
    ),
  };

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
        <>
          <CleanupLaneSummary
            lanes={{
              uploads: uploads.data,
              publications: publications.data,
              privateObjects: privateObjects.data,
              scriptReviewReports: scriptReviewReports.data,
            }}
          />
          {CLEANUP_LANES.filter((lane) => !clear(lane)).map((lane) => sections[lane])}
          {CLEANUP_LANES.some(clear) ? (
            <div className="c-admin-clear-list">
              {CLEANUP_LANES.filter(clear).map((lane) => sections[lane])}
            </div>
          ) : null}
        </>
      )}
    </AdministrationPage>
  );
}
