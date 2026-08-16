'use client';

import type { ReactNode } from 'react';
import type { Route } from 'next';
import { useSWRConfig } from 'swr';

import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@/modules/administration/domain';
import { cleanupAdministrationRoute } from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';

import { AdministrationPage } from '../admin-page';
import {
  PrivateObjectCleanupSection,
  PublicationCleanupSection,
  UploadCleanupSection,
} from '../cleanup-administration';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import {
  useAdministrationPrivateObjectCleanup,
  useAdministrationPublicationCleanup,
  useAdministrationUploadCleanup,
} from './hooks';

export type CleanupAdministrationQueries = Readonly<{
  uploads: ListWorkshopUploadCleanupQueryV1;
  privateObjects: ListWorkshopPrivateObjectCleanupQueryV1;
  publications: ListWorkshopPublicationCleanupQueryV1;
}>;

function LaneState({
  children,
  data,
  error,
  loadingDescription,
  loadingTitle,
  reset,
  returnTo,
}: Readonly<{
  children: (actionsDisabled: boolean) => ReactNode;
  data: boolean;
  error: unknown;
  loadingDescription: string;
  loadingTitle: string;
  reset: () => void;
  returnTo: Route;
}>) {
  if (shouldWithdrawWorkshopData(error)) {
    return (
      <AdministrationDataFailure
        error={error}
        reset={reset}
        returnTo={returnTo}
      />
    );
  }
  if (data) {
    return error ? (
      <AdministrationStaleData error={error} reset={reset}>
        {children(true)}
      </AdministrationStaleData>
    ) : children(false);
  }
  if (error) {
    return (
      <AdministrationDataFailure
        error={error}
        reset={reset}
        returnTo={returnTo}
      />
    );
  }
  return (
    <AdministrationDataLoading
      description={loadingDescription}
      title={loadingTitle}
    />
  );
}

export function AdministrationCleanupData({
  queries,
}: Readonly<{ queries: CleanupAdministrationQueries }>) {
  const { mutate } = useSWRConfig();
  const uploads = useAdministrationUploadCleanup(queries.uploads);
  const privateObjects = useAdministrationPrivateObjectCleanup(queries.privateObjects);
  const publications = useAdministrationPublicationCleanup(queries.publications);
  const routeQuery = {
    uploadCursor: queries.uploads.cursor,
    privateObjectCursor: queries.privateObjects.cursor,
    publicationCursor: queries.publications.cursor,
  };
  const returnTo = cleanupAdministrationRoute(routeQuery);
  const uploadNextHref = uploads.data?.nextCursor
    ? cleanupAdministrationRoute({
        ...routeQuery,
        uploadCursor: uploads.data.nextCursor,
      })
    : null;
  const privateObjectNextHref = privateObjects.data?.nextCursor
    ? cleanupAdministrationRoute({
        ...routeQuery,
        privateObjectCursor: privateObjects.data.nextCursor,
      })
    : null;
  const publicationNextHref = publications.data?.nextCursor
    ? cleanupAdministrationRoute({
        ...routeQuery,
        publicationCursor: publications.data.nextCursor,
      })
    : null;

  return (
    <AdministrationPage
      lead="分别核查三个清理领域中已经超过完整协调窗口的任务；后台交接正在等待时不会重复安排。"
      section="cleanup"
      title="清理异常"
    >
      <div className="l-stack l-stack--lg">
        <LaneState
          data={uploads.data !== undefined}
          error={uploads.error}
          loadingDescription="正在加载超过处理窗口的上传清理。"
          loadingTitle="正在读取上传过期清理…"
          reset={() => { void uploads.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => uploads.data ? (
            <UploadCleanupSection
              actionsDisabled={actionsDisabled}
              items={uploads.data.items}
              nextHref={uploadNextHref}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationUploadCleanupChanged(
                  queries.uploads,
                ).map((key) => mutate(key)),
              )}
            />
          ) : null}
        </LaneState>

        <LaneState
          data={privateObjects.data !== undefined}
          error={privateObjects.error}
          loadingDescription="正在加载超过处理窗口的私有资源回收。"
          loadingTitle="正在读取私有资源回收…"
          reset={() => { void privateObjects.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => privateObjects.data ? (
            <PrivateObjectCleanupSection
              actionsDisabled={actionsDisabled}
              items={privateObjects.data.items}
              nextHref={privateObjectNextHref}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPrivateObjectCleanupChanged(
                  queries.privateObjects,
                ).map((key) => mutate(key)),
              )}
            />
          ) : null}
        </LaneState>

        <LaneState
          data={publications.data !== undefined}
          error={publications.error}
          loadingDescription="正在加载超过处理窗口的发布资源清理。"
          loadingTitle="正在读取发布资源清理…"
          reset={() => { void publications.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => publications.data ? (
            <PublicationCleanupSection
              actionsDisabled={actionsDisabled}
              items={publications.data.items}
              nextHref={publicationNextHref}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPublicationCleanupChanged(
                  queries.publications,
                ).map((key) => mutate(key)),
              )}
            />
          ) : null}
        </LaneState>
      </div>
    </AdministrationPage>
  );
}
