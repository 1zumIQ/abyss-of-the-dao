'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './cleanup-messages';

import { CircleCheckBig } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  workshopPrivateObjectCleanupReprocessResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopScriptReviewReportCleanupReprocessResponseCodec,
  workshopUploadCleanupReprocessResponseCodec,
  type WorkshopPrivateObjectCleanupItemV2,
  type WorkshopPublicationCleanupItemV2,
  type WorkshopScriptReviewReportCleanupItemV2,
  type WorkshopUploadCleanupItemV1,
} from '@daoyuan/workshop-administration/domain';

import {
  CleanupReprocessAction,
  type CleanupReprocessResponseSchema,
} from './actions/cleanup-reprocess-action';
import {
  packageReleaseGovernanceRoute,
  publisherAdministrationDetailRoute,
} from '@daoyuan/workshop-administration/routes';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { AdministrationIdentity } from './administration-list';
import { formatAdministrationDateTime } from './format';

type CleanupItem = Omit<
  WorkshopUploadCleanupItemV1,
  'uploadIntentId'
> | Omit<WorkshopPrivateObjectCleanupItemV2, 'privateObjectId'>
  | Omit<WorkshopPublicationCleanupItemV2, 'cleanupBatchId'>
  | Omit<WorkshopScriptReviewReportCleanupItemV2, 'packageRecordId'>;

/** The lanes in the order the summary and the page show them. */
export const CLEANUP_LANES = ['uploads', 'publications', 'privateObjects', 'scriptReviewReports'] as const;

export type CleanupLane = (typeof CLEANUP_LANES)[number];

/** Each lane's section, which its summary card links to. */
const cleanupLaneIds = {
  uploads: 'cleanup-uploads',
  publications: 'cleanup-publications',
  privateObjects: 'cleanup-private-objects',
  scriptReviewReports: 'cleanup-script-review-reports',
} as const satisfies Readonly<Record<CleanupLane, string>>;

function formatDelay(milliseconds: number, locale: Locale = DEFAULT_LOCALE): string {
  const totalHours = Math.max(1, Math.floor(milliseconds / (60 * 60 * 1_000)));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return [
    days > 0 ? translate(messages, locale, days === 1 ? "formatdelay.day" : "formatdelay.days", { value1: String(days) }) : null,
    hours > 0 ? translate(messages, locale, hours === 1 ? "formatdelay.hour" : "formatdelay.hours", { value1: String(hours) }) : null,
  ].filter(Boolean).join(' ');
}

function useCleanupLaneTitles(): Readonly<Record<CleanupLane, string>> {
  const translateCopy = useTranslations(messages);
  return {
    uploads: translateCopy("uploadcleanupsection.expiredUploadCleanup"),
    privateObjects: translateCopy("privateobjectcleanupsection.privateAssetReclamation"),
    publications: translateCopy("publicationcleanupsection.publicationAssetCleanup"),
    scriptReviewReports: translateCopy("scriptreviewreportcleanupsection.scriptAnalysisReportCleanup"),
  };
}

/**
 * One card per lane that jumps to it. Counts are the loaded page, with a plus when more remain; a
 * lane still loading shows a dash.
 */
export function CleanupLaneSummary({
  lanes,
}: Readonly<{
  lanes: Readonly<Record<CleanupLane, Readonly<{
    items: readonly CleanupItem[];
    nextCursor: unknown;
  }> | undefined>>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const titles = useCleanupLaneTitles();
  return (
    <nav aria-label={translateCopy("cleanuplanes.label")} className="c-admin-lanes">
      {CLEANUP_LANES.map((lane) => {
        const page = lanes[lane];
        const oldest = page ? Math.max(0, ...page.items.map((item) => item.overdueMilliseconds)) : 0;
        // A lane that records failures counts the failing items; the others say how late the oldest is.
        const failing = page?.items.filter((item) => 'latestFailureAt' in item && item.latestFailureAt !== null).length ?? 0;
        return (
          <a
            className="c-admin-lane"
            data-tone={page ? (page.items.length > 0 ? 'attention' : 'clear') : undefined}
            href={`#${cleanupLaneIds[lane]}`}
            key={lane}
          >
            <span className="c-admin-lane__count">
              {page ? `${page.items.length}${page.nextCursor ? '+' : ''}` : '—'}
            </span>
            <span className="c-admin-lane__label">{titles[lane]}</span>
            {page ? (
              <span className="c-admin-lane__meta">
                {page.items.length === 0
                  ? translateCopy("cleanuplanes.clear")
                  : failing > 0
                    ? translateCopy("cleanuplanes.failing", { count: String(failing) })
                    : translateCopy("cleanuplanes.oldest", { value1: formatDelay(oldest, locale) })}
              </span>
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}

type CleanupColumns = Readonly<{ failure?: boolean; pendingReports?: boolean }>;

function CleanupRow({
  actionsDisabled,
  columns,
  item,
  itemTitle,
  onReadModelChanged,
  pathname,
  reprocessReport,
  reprocessResponseSchema,
  stateLabels,
}: Readonly<{
  actionsDisabled: boolean;
  columns: CleanupColumns;
  item: CleanupItem;
  itemTitle: string;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  reprocessReport: WorkshopRequestReport;
  reprocessResponseSchema: CleanupReprocessResponseSchema;
  stateLabels: Readonly<Record<string, string>>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const workName = item.work === null
    ? null
    : item.work.title ?? translateCopy("cleanuprow.unpublishedWork");
  const failure = 'failureSummary' in item ? item : null;
  return (
    <tr>
      <td data-cell="primary">
        <AdministrationIdentity
          context={<CleanupItemOwners item={item} workName={workName} />}
          icon={item.work?.title ? Array.from(item.work.title)[0] : '—'}
          title={itemTitle}
          tone="ink"
        />
      </td>
      <td>{stateLabels[item.state] ?? translateCopy("cleanuprow.needsInvestigation")}</td>
      <td>{formatAdministrationDateTime(item.plannedAt, locale)}</td>
      <td><span className="c-admin-table__warning">{formatDelay(item.overdueMilliseconds, locale)}</span></td>
      {columns.pendingReports ? (
        <td data-align="end">{'pendingReportCount' in item ? item.pendingReportCount : null}</td>
      ) : null}
      {columns.failure ? (
        failure && (failure.failureSummary || failure.latestFailureAt) ? (
          <td data-cell="detail" title={failure.failureSummary ?? undefined}>
            <span className="c-admin-table__detail">
              <span>{failure.failureSummary ?? translateCopy("cleanuprow.noFailureSummaryAvailable")}</span>
              {failure.latestFailureAt
                ? <small>{formatAdministrationDateTime(failure.latestFailureAt, locale)}</small>
                : null}
            </span>
          </td>
        ) : (
          <td><span className="c-admin-table__none">{translateCopy("cleanuprow.noFailuresRecorded")}</span></td>
        )
      ) : null}
      <td data-cell="actions">
        <div className="c-admin-table__actions">
          <CleanupReprocessAction
            disabled={actionsDisabled}
            latestFailureAt={failure?.latestFailureAt ?? null}
            onReadModelChanged={onReadModelChanged}
            pathname={pathname}
            report={reprocessReport}
            responseSchema={reprocessResponseSchema}
            scheduling={item.scheduling}
            targetLabel={workName === null
              ? itemTitle
              : translateCopy("cleanuprow.itemOfWork", { item: itemTitle, work: workName })}
          />
        </div>
      </td>
    </tr>
  );
}

/**
 * Whose item it is: the work, linking to its versions once it has a published release, and the
 * publisher, linking to their page.
 */
function CleanupItemOwners({
  item,
  workName,
}: Readonly<{ item: CleanupItem; workName: string | null }>) {
  const translateCopy = useTranslations(messages);
  const { work, publisher } = item;
  if (work === null && publisher === null) {
    return translateCopy("cleanuprow.noLinkedWork");
  }
  return (
    <>
      {work === null || workName === null ? translateCopy("cleanuprow.noLinkedWork") : (
        <>
          {translateCopy("cleanuprow.for")}{' '}
          {work.title === null ? (
            <span title={work.packageId}>{workName}</span>
          ) : (
            <NavigationLink href={packageReleaseGovernanceRoute(work.packageRecordId)}>{workName}</NavigationLink>
          )}
        </>
      )}
      {publisher === null ? null : (
        <>
          {' · '}{translateCopy("cleanuprow.by")}{' '}
          <NavigationLink href={publisherAdministrationDetailRoute(publisher.publisherId)}>
            {publisher.displayName}
          </NavigationLink>
        </>
      )}
    </>
  );
}

/** A lane with stalled items is a table in a panel; a clear lane collapses to one line. */
function CleanupSection({
  actionsDisabled = false,
  columns,
  description,
  emptyDescription,
  itemTitle,
  items,
  lane,
  onReadModelChanged,
  pager,
  pathnameFor,
  reprocessReport,
  reprocessResponseSchema,
  resourceKey,
  stateLabels,
}: Readonly<{
  actionsDisabled?: boolean;
  columns: CleanupColumns;
  description: string;
  emptyDescription: string;
  itemTitle: string;
  items: readonly CleanupItem[];
  lane: CleanupLane;
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
  pathnameFor: (item: CleanupItem) => string;
  reprocessReport: WorkshopRequestReport;
  reprocessResponseSchema: CleanupReprocessResponseSchema;
  resourceKey: (item: CleanupItem) => string;
  stateLabels: Readonly<Record<string, string>>;
}>) {
  const translateCopy = useTranslations(messages);
  const title = useCleanupLaneTitles()[lane];
  return (
    <section aria-label={title} className="l-stack" id={cleanupLaneIds[lane]}>
      {items.length === 0 ? (
        <p className="c-admin-clear">
          <CircleCheckBig aria-hidden="true" />
          <strong>{title}</strong>
          {emptyDescription}
        </p>
      ) : (
        <div className="c-panel">
          <div className="c-panel__head">
            <h2 className="c-panel__title">{title}</h2>
            <span className="c-panel__meta">{description}</span>
          </div>
          <div className="c-admin-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">{translateCopy("cleanuprow.item")}</th>
                  <th scope="col">{translateCopy("cleanuprow.status")}</th>
                  <th scope="col">{translateCopy("cleanuprow.scheduled")}</th>
                  <th scope="col">{translateCopy("cleanuprow.delayed")}</th>
                  {columns.pendingReports
                    ? <th data-align="end" scope="col">{translateCopy("cleanuprow.pendingReports")}</th>
                    : null}
                  {columns.failure ? <th scope="col">{translateCopy("cleanuprow.latestFailure")}</th> : null}
                  <th data-cell="actions" scope="col"><span className="sr-only">{translateCopy("cleanuprow.actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <CleanupRow
                    actionsDisabled={actionsDisabled}
                    columns={columns}
                    item={item}
                    itemTitle={itemTitle}
                    key={resourceKey(item)}
                    onReadModelChanged={onReadModelChanged}
                    pathname={pathnameFor(item)}
                    reprocessReport={reprocessReport}
                    reprocessResponseSchema={reprocessResponseSchema}
                    stateLabels={stateLabels}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {pager}
    </section>
  );
}

export function UploadCleanupSection({
  actionsDisabled,
  items,
  onReadModelChanged,
  pager,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopUploadCleanupItemV1[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const uploadStateLabels = Object.freeze({
  reserved: translateCopy("uploadstatelabels.awaitingUpload"),
  processing: translateCopy("uploadstatelabels.processing"),
  ready: translateCopy("uploadstatelabels.ready"),
  attached: translateCopy("uploadstatelabels.linked"),
  failed: translateCopy("uploadstatelabels.failed"),
  expired: translateCopy("uploadstatelabels.expired"),
} satisfies Readonly<Record<string, string>>);
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      columns={{}}
      description={translateCopy("uploadcleanupsection.showsOnlyTemporaryUploadsPastTheServerDeadlineWith")}
      emptyDescription={translateCopy("uploadcleanupsection.temporaryUploadsHaveSettledOrHaveNotReachedTheir")}
      itemTitle={translateCopy("cleanupkind.upload")}
      items={items}
      lane="uploads"
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/uploads/${encodeURIComponent(
          (item as WorkshopUploadCleanupItemV1).uploadIntentId,
        )}/reprocess`
      )}
      reprocessReport={{ subsystem: 'administration', operation: 'reprocess_upload_cleanup' }}
      reprocessResponseSchema={workshopUploadCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (item as WorkshopUploadCleanupItemV1).uploadIntentId}
      stateLabels={uploadStateLabels}
    />
  );
}

export function PrivateObjectCleanupSection({
  actionsDisabled,
  items,
  onReadModelChanged,
  pager,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopPrivateObjectCleanupItemV2[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const privateObjectStateLabels = Object.freeze({
  planned: translateCopy("privateobjectstatelabels.awaitingWrite"),
  active: translateCopy("privateobjectstatelabels.awaitingReclamation"),
  pending_delete: translateCopy("privateobjectstatelabels.awaitingDeletion"),
  deleted: translateCopy("privateobjectstatelabels.deleted"),
} satisfies Readonly<Record<string, string>>);
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      columns={{ failure: true }}
      description={translateCopy("privateobjectcleanupsection.showsOnlyPrivateAssetsDueForReclamationOrRetry")}
      emptyDescription={translateCopy("privateobjectcleanupsection.privateAssetReclamationHasCompletedOrIsWaitingOr")}
      itemTitle={translateCopy("cleanupkind.privateObject")}
      items={items}
      lane="privateObjects"
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/private-objects/${encodeURIComponent(
          (item as WorkshopPrivateObjectCleanupItemV2).privateObjectId,
        )}/reprocess`
      )}
      reprocessReport={{ subsystem: 'administration', operation: 'reprocess_private_object_cleanup' }}
      reprocessResponseSchema={workshopPrivateObjectCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopPrivateObjectCleanupItemV2).privateObjectId
      )}
      stateLabels={privateObjectStateLabels}
    />
  );
}

export function PublicationCleanupSection({
  actionsDisabled,
  items,
  onReadModelChanged,
  pager,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopPublicationCleanupItemV2[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const publicationStateLabels = Object.freeze({
  waiting_for_workflows: translateCopy("publicationstatelabels.awaitingPublicationWorkflowCompletion"),
  pending: translateCopy("publicationstatelabels.awaitingCleanup"),
  failed: translateCopy("publicationstatelabels.cleanupFailed"),
  succeeded: translateCopy("publicationstatelabels.completed"),
} satisfies Readonly<Record<string, string>>);
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      columns={{ failure: true }}
      description={translateCopy("publicationcleanupsection.showsOnlyPublicationAssetCleanupStalledForOverTwo")}
      emptyDescription={translateCopy("publicationcleanupsection.publicationAssetCleanupHasCompletedOrIsWaitingOr")}
      itemTitle={translateCopy("cleanupkind.publication")}
      items={items}
      lane="publications"
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/publication-cleanups/${encodeURIComponent(
          (item as WorkshopPublicationCleanupItemV2).cleanupBatchId,
        )}/reprocess`
      )}
      reprocessReport={{ subsystem: 'administration', operation: 'reprocess_publication_cleanup' }}
      reprocessResponseSchema={workshopPublicationCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopPublicationCleanupItemV2).cleanupBatchId
      )}
      stateLabels={publicationStateLabels}
    />
  );
}

export function ScriptReviewReportCleanupSection({
  actionsDisabled,
  items,
  onReadModelChanged,
  pager,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopScriptReviewReportCleanupItemV2[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const scriptReviewReportStateLabels = Object.freeze({
  pending: translateCopy("scriptreviewreportstatelabels.awaitingDeletion"),
  deleted: translateCopy("scriptreviewreportstatelabels.deleted"),
  blocked: translateCopy("scriptreviewreportstatelabels.keptForInvestigation"),
} satisfies Readonly<Record<string, string>>);
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      columns={{ failure: true, pendingReports: true }}
      description={translateCopy("scriptreviewreportcleanupsection.showsOnlyReportsOfDeletedPackagesStalledForOverTwo")}
      emptyDescription={translateCopy("scriptreviewreportcleanupsection.reportCleanupHasCompletedOrIsWaitingOrRetrying")}
      itemTitle={translateCopy("scriptreviewreportcleanupsection.analysisReportsOfADeletedPackage")}
      items={items}
      lane="scriptReviewReports"
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/script-review-report-cleanups/${encodeURIComponent(
          (item as WorkshopScriptReviewReportCleanupItemV2).packageRecordId,
        )}/reprocess`
      )}
      reprocessReport={{ subsystem: 'administration', operation: 'reprocess_script_review_report_cleanup' }}
      reprocessResponseSchema={workshopScriptReviewReportCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopScriptReviewReportCleanupItemV2).packageRecordId
      )}
      stateLabels={scriptReviewReportStateLabels}
    />
  );
}
