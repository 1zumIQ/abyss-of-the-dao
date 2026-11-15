'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Badge } from '@daoyuan/ui/badge';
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
} from '@daoyuan/workshop-governance/administration/domain';

import {
  CleanupReprocessAction,
  type CleanupReprocessResponseSchema,
} from './actions/cleanup-reprocess-action';
import { formatAdministrationDateTime } from './format';

type CleanupItem = Omit<
  WorkshopUploadCleanupItemV1,
  'uploadIntentId'
> | Omit<WorkshopPrivateObjectCleanupItemV2, 'privateObjectId'>
  | Omit<WorkshopPublicationCleanupItemV2, 'cleanupBatchId'>
  | Omit<WorkshopScriptReviewReportCleanupItemV2, 'packageRecordId'>;







function formatDelay(milliseconds: number, locale: Locale = DEFAULT_LOCALE): string {
  const hours = Math.max(1, Math.floor(milliseconds / (60 * 60 * 1_000)));
  if (hours < 24) return translate(messages, locale, "formatdelay.hours", { value1: String(hours) });
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours === 0 ? translate(messages, locale, "formatdelay.days", { value1: String(days) }) : translate(messages, locale, "formatdelay.daysHours", { value1: String(days), value2: String(remainingHours) });
}

function CleanupRow({
  actionsDisabled,
  item,
  onReadModelChanged,
  pathname,
  reprocessResponseSchema,
  stateLabels,
}: Readonly<{
  actionsDisabled: boolean;
  item: CleanupItem;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  reprocessResponseSchema: CleanupReprocessResponseSchema;
  stateLabels: Readonly<Record<string, string>>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-rowlist__row">
      <div className="c-rowlist__main">
        <div className="c-rowlist__title">
          <h3 className="c-rowlist__name">{item.title}</h3>
          <Badge variant={item.scheduling ? 'info' : 'destructive'}>
            {item.scheduling ? translateCopy("cleanupreprocessaction.scheduling") : translateCopy("cleanuprow.actionRequired")}
          </Badge>
        </div>
        <p className="c-rowlist__id">
          {item.publisherLabel ? translateCopy("cleanuprow.publisher", { value1: String(item.publisherLabel) }) : translateCopy("cleanuprow.platformContentOrPublisherInformationIsUnavailable")}
        </p>
        <dl className="c-admin-facts">
          <div className="c-admin-facts__item">
            <dt>{translateCopy("cleanuprow.currentStatus")}</dt>
            <dd>{stateLabels[item.state] ?? translateCopy("cleanuprow.needsInvestigation")}</dd>
          </div>
          <div className="c-admin-facts__item">
            <dt>{translateCopy("cleanuprow.scheduled")}</dt>
            <dd>{formatAdministrationDateTime(item.plannedAt, locale)}</dd>
          </div>
          <div className="c-admin-facts__item">
            <dt>{translateCopy("cleanuprow.delayed")}</dt>
            <dd>{formatDelay(item.overdueMilliseconds, locale)}</dd>
          </div>
          {'pendingReportCount' in item ? (
            <div className="c-admin-facts__item">
              <dt>{translateCopy("cleanuprow.pendingReports")}</dt>
              <dd>{item.pendingReportCount}</dd>
            </div>
          ) : null}
          {'failureSummary' in item ? (
            <>
              <div className="c-admin-facts__item">
                <dt>{translateCopy("cleanuprow.latestFailureAt")}</dt>
                <dd>
                  {item.latestFailureAt
                    ? formatAdministrationDateTime(item.latestFailureAt, locale)
                    : translateCopy("cleanuprow.noFailuresRecorded")}
                </dd>
              </div>
              <div className="c-admin-facts__item">
                <dt>{translateCopy("cleanuprow.latestFailure")}</dt>
                <dd>{item.failureSummary ?? translateCopy("cleanuprow.noFailureSummaryAvailable")}</dd>
              </div>
            </>
          ) : null}
        </dl>
      </div>
      <div className="c-rowlist__actions">
        <CleanupReprocessAction
          disabled={actionsDisabled}
          onReadModelChanged={onReadModelChanged}
          pathname={pathname}
          responseSchema={reprocessResponseSchema}
          scheduling={item.scheduling}
          targetLabel={item.title}
        />
      </div>
    </div>
  );
}

function CleanupSection({
  actionsDisabled = false,
  description,
  emptyDescription,
  items,
  onReadModelChanged,
  pager,
  pathnameFor,
  reprocessResponseSchema,
  resourceKey,
  stateLabels,
  title,
}: Readonly<{
  actionsDisabled?: boolean;
  description: string;
  emptyDescription: string;
  items: readonly CleanupItem[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
  pathnameFor: (item: CleanupItem) => string;
  reprocessResponseSchema: CleanupReprocessResponseSchema;
  resourceKey: (item: CleanupItem) => string;
  stateLabels: Readonly<Record<string, string>>;
  title: string;
}>) {
  return (
    <section aria-label={title} className="l-stack">
      <div className="l-stack l-stack--sm">
        <h2>{title}</h2>
        {items.length > 0 ? <p className="c-muted">{description}</p> : null}
      </div>
      {items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__description">{emptyDescription}</p>
        </div>
      ) : (
        <div className="c-rowlist">
          {items.map((item) => (
            <CleanupRow
              actionsDisabled={actionsDisabled}
              item={item}
              key={resourceKey(item)}
              onReadModelChanged={onReadModelChanged}
              pathname={pathnameFor(item)}
              reprocessResponseSchema={reprocessResponseSchema}
              stateLabels={stateLabels}
            />
          ))}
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
      description={translateCopy("uploadcleanupsection.showsOnlyTemporaryUploadsPastTheServerDeadlineWith")}
      emptyDescription={translateCopy("uploadcleanupsection.temporaryUploadsHaveSettledOrHaveNotReachedTheir")}
      items={items}
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/uploads/${encodeURIComponent(
          (item as WorkshopUploadCleanupItemV1).uploadIntentId,
        )}/reprocess`
      )}
      reprocessResponseSchema={workshopUploadCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (item as WorkshopUploadCleanupItemV1).uploadIntentId}
      stateLabels={uploadStateLabels}
      title={translateCopy("uploadcleanupsection.expiredUploadCleanup")}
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
      description={translateCopy("privateobjectcleanupsection.showsOnlyPrivateAssetsDueForReclamationOrRetry")}
      emptyDescription={translateCopy("privateobjectcleanupsection.privateAssetReclamationHasCompletedOrIsWaitingOr")}
      items={items}
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/private-objects/${encodeURIComponent(
          (item as WorkshopPrivateObjectCleanupItemV2).privateObjectId,
        )}/reprocess`
      )}
      reprocessResponseSchema={workshopPrivateObjectCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopPrivateObjectCleanupItemV2).privateObjectId
      )}
      stateLabels={privateObjectStateLabels}
      title={translateCopy("privateobjectcleanupsection.privateAssetReclamation")}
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
      description={translateCopy("publicationcleanupsection.showsOnlyPublicationAssetCleanupStalledForOverTwo")}
      emptyDescription={translateCopy("publicationcleanupsection.publicationAssetCleanupHasCompletedOrIsWaitingOr")}
      items={items}
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/publication-cleanups/${encodeURIComponent(
          (item as WorkshopPublicationCleanupItemV2).cleanupBatchId,
        )}/reprocess`
      )}
      reprocessResponseSchema={workshopPublicationCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopPublicationCleanupItemV2).cleanupBatchId
      )}
      stateLabels={publicationStateLabels}
      title={translateCopy("publicationcleanupsection.publicationAssetCleanup")}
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
  // The deleted package has no name left; every issue shares this localized title.
  const title = translateCopy("scriptreviewreportcleanupsection.analysisReportsOfADeletedPackage");
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      description={translateCopy("scriptreviewreportcleanupsection.showsOnlyReportsOfDeletedPackagesStalledForOverTwo")}
      emptyDescription={translateCopy("scriptreviewreportcleanupsection.reportCleanupHasCompletedOrIsWaitingOrRetrying")}
      items={items.map((item) => ({ ...item, title }))}
      onReadModelChanged={onReadModelChanged}
      pager={pager}
      pathnameFor={(item) => (
        `/workshop/api/admin/script-review-report-cleanups/${encodeURIComponent(
          (item as WorkshopScriptReviewReportCleanupItemV2).packageRecordId,
        )}/reprocess`
      )}
      reprocessResponseSchema={workshopScriptReviewReportCleanupReprocessResponseCodec.decodedSchema}
      resourceKey={(item) => (
        (item as WorkshopScriptReviewReportCleanupItemV2).packageRecordId
      )}
      stateLabels={scriptReviewReportStateLabels}
      title={translateCopy("scriptreviewreportcleanupsection.scriptAnalysisReportCleanup")}
    />
  );
}
