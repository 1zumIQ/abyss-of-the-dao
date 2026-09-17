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
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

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
    return (
      <AdministrationStaleData error={error} reset={reset}>
        {children(Boolean(error))}
      </AdministrationStaleData>
    );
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
  const pages = useCursorPages({
    initial: {
      uploads: queries.uploads.cursor ?? null,
      privateObjects: queries.privateObjects.cursor ?? null,
      publications: queries.publications.cursor ?? null,
    },
    hrefFor: (cursors) => cleanupAdministrationRoute({
      uploadCursor: cursors.uploads,
      privateObjectCursor: cursors.privateObjects,
      publicationCursor: cursors.publications,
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
  };
  const uploads = useAdministrationUploadCleanup(currentQueries.uploads);
  const privateObjects = useAdministrationPrivateObjectCleanup(
    currentQueries.privateObjects,
  );
  const publications = useAdministrationPublicationCleanup(
    currentQueries.publications,
  );
  const routeQuery = {
    uploadCursor: pages.cursors.uploads,
    privateObjectCursor: pages.cursors.privateObjects,
    publicationCursor: pages.cursors.publications,
  };
  const returnTo = cleanupAdministrationRoute(routeQuery);
  const uploadPager = pages.pager('uploads', {
    nextCursor: uploads.data?.nextCursor,
    pending: uploads.isLoading,
  });
  const privateObjectPager = pages.pager('privateObjects', {
    nextCursor: privateObjects.data?.nextCursor,
    pending: privateObjects.isLoading,
  });
  const publicationPager = pages.pager('publications', {
    nextCursor: publications.data?.nextCursor,
    pending: publications.isLoading,
  });

  return (
    <AdministrationPage
      lead="查看长期未完成且当前没有任务在运行的清理项；正常等待或重试的任务不会重复安排。"
      section="cleanup"
      title="清理异常"
    >
      <div className="l-stack l-stack--lg">
        <LaneState
          data={uploads.data !== undefined}
          error={uploads.error}
          loadingDescription="正在加载长期未完成的上传清理。"
          loadingTitle="正在读取上传过期清理…"
          reset={() => { void uploads.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => uploads.data ? (
            <UploadCleanupSection
              actionsDisabled={actionsDisabled}
              items={uploads.data.items}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationUploadCleanupChanged(
                  currentQueries.uploads,
                ).map((key) => mutate(key)),
              )}
              pager={uploadPager}
            />
          ) : null}
        </LaneState>

        <LaneState
          data={privateObjects.data !== undefined}
          error={privateObjects.error}
          loadingDescription="正在加载长期未完成的私有资源回收。"
          loadingTitle="正在读取私有资源回收…"
          reset={() => { void privateObjects.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => privateObjects.data ? (
            <PrivateObjectCleanupSection
              actionsDisabled={actionsDisabled}
              items={privateObjects.data.items}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPrivateObjectCleanupChanged(
                  currentQueries.privateObjects,
                ).map((key) => mutate(key)),
              )}
              pager={privateObjectPager}
            />
          ) : null}
        </LaneState>

        <LaneState
          data={publications.data !== undefined}
          error={publications.error}
          loadingDescription="正在加载长期未完成的发布资源清理。"
          loadingTitle="正在读取发布资源清理…"
          reset={() => { void publications.mutate(); }}
          returnTo={returnTo}
        >
          {(actionsDisabled) => publications.data ? (
            <PublicationCleanupSection
              actionsDisabled={actionsDisabled}
              items={publications.data.items}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPublicationCleanupChanged(
                  currentQueries.publications,
                ).map((key) => mutate(key)),
              )}
              pager={publicationPager}
            />
          ) : null}
        </LaneState>
      </div>
    </AdministrationPage>
  );
}
