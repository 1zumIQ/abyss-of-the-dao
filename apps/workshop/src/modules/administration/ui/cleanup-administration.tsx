'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Badge } from '@daoyuan/ui/badge';
import type { ReactNode } from 'react';

import type {
  WorkshopPrivateObjectCleanupItemV1,
  WorkshopPublicationCleanupItemV1,
  WorkshopUploadCleanupItemV1,
} from '@/modules/administration/domain';

import { CleanupReprocessAction } from './actions/cleanup-reprocess-action';
import { formatAdministrationDateTime } from './format';

type CleanupItem = Omit<
  WorkshopUploadCleanupItemV1,
  'uploadIntentId'
> | Omit<WorkshopPrivateObjectCleanupItemV1, 'privateObjectId'>
  | Omit<WorkshopPublicationCleanupItemV1, 'cleanupBatchId'>;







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
  stateLabels,
}: Readonly<{
  actionsDisabled: boolean;
  item: CleanupItem;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  stateLabels: Readonly<Record<string, string>>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-rowlist__row">
      <div className="c-admin-row__main">
        <div className="c-admin-row__title">
          <h3 className="c-admin-row__name">{item.title}</h3>
          <Badge variant={item.scheduling ? 'secondary' : 'destructive'}>
            {item.scheduling ? translateCopy("cleanupreprocessaction.scheduling") : translateCopy("cleanuprow.actionRequired")}
          </Badge>
        </div>
        <p className="c-admin-row__id">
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
          {'attemptCount' in item ? (
            <>
              <div className="c-admin-facts__item">
                <dt>{translateCopy("cleanuprow.latestAttempt")}</dt>
                <dd>
                  {item.latestAttemptAt
                    ? formatAdministrationDateTime(item.latestAttemptAt, locale)
                    : translateCopy("cleanuprow.noAttemptsRecorded")}
                </dd>
              </div>
              <div className="c-admin-facts__item">
                <dt>{translateCopy("cleanuprow.attemptCount")}</dt>
                <dd>{item.attemptCount}</dd>
              </div>
              <div className="c-admin-facts__item">
                <dt>{translateCopy("cleanuprow.latestFailure")}</dt>
                <dd>{item.failureSummary ?? translateCopy("cleanuprow.noFailureSummaryAvailable")}</dd>
              </div>
            </>
          ) : null}
        </dl>
      </div>
      <div className="c-admin-row__actions">
        <CleanupReprocessAction
          disabled={actionsDisabled}
          onReadModelChanged={onReadModelChanged}
          pathname={pathname}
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
  resourceKey: (item: CleanupItem) => string;
  stateLabels: Readonly<Record<string, string>>;
  title: string;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <section aria-label={title} className="l-stack">
      <div className="l-stack l-stack--sm">
        <h2>{title}</h2>
        <p className="c-muted">{description}</p>
      </div>
      {items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("cleanupsection.noExceptionalTasks")}</p>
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
  items: readonly WorkshopPrivateObjectCleanupItemV1[];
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
          (item as WorkshopPrivateObjectCleanupItemV1).privateObjectId,
        )}/reprocess`
      )}
      resourceKey={(item) => (
        (item as WorkshopPrivateObjectCleanupItemV1).privateObjectId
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
  items: readonly WorkshopPublicationCleanupItemV1[];
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const publicationStateLabels = Object.freeze({
  waiting_for_workflows: translateCopy("publicationstatelabels.awaitingPublicationWorkflowCompletion"),
  pending: translateCopy("publicationstatelabels.awaitingCleanup"),
  running: translateCopy("publicationstatelabels.cleaningUp"),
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
          (item as WorkshopPublicationCleanupItemV1).cleanupBatchId,
        )}/reprocess`
      )}
      resourceKey={(item) => (
        (item as WorkshopPublicationCleanupItemV1).cleanupBatchId
      )}
      stateLabels={publicationStateLabels}
      title={translateCopy("publicationcleanupsection.publicationAssetCleanup")}
    />
  );
}
