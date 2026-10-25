'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { useId, type ReactNode } from 'react';

import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { FailureDetails } from './FailureDetails';
import { WorkshopDataError } from '@/modules/client-data';

/** A failed refresh pauses the mounted content; clearing the error resumes it without remounting. */
export function StaleData({
  children,
  error,
  description,
  legend,
  onRetry,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  description?: string;
  legend?: string;
  onRetry: () => void | Promise<unknown>;
}>) {
  const translateCopy = useTranslations(messages);
  const active = Boolean(error);
  description ??= translateCopy("workshopstaledata.thisRefreshFailedRelatedFormsArePausedToAvoid");
  legend ??= translateCopy("workshopstaledata.outdatedDataRelatedActionsArePaused");
  const descriptionId = useId();

  return (
    <>
      <div className={active ? 'c-workshop-stale-data__status' : 'c-workshop-stale-data__status c-workshop-stale-data__status--idle'}>
        <FeedbackStatus
          className="gap-1"
          label={translateCopy("workshopstaledata.outdatedData")}
          message={active ? description : null}
          summary={translateCopy("workshopstaledata.paused")}
          tone="warning"
          descriptionId={descriptionId}
        >
          {error instanceof WorkshopDataError ? <FailureDetails failureId={error.failureId} code={error.code} /> : null}
        </FeedbackStatus>
        <div className="c-workshop-stale-data__retry">
          {active ? <RefreshActionButton label={translateCopy("workshopstaledata.reloadLatestState")} size="icon-sm" variant="ghost" onClick={onRetry} /> : null}
        </div>
      </div>
      <fieldset
        aria-describedby={active ? descriptionId : undefined}
        aria-disabled={active || undefined}
        className="c-workshop-stale-data"
        disabled={active}
        inert={active}
      >
        <legend className="sr-only">{active ? legend : null}</legend>
        {children}
      </fieldset>
    </>
  );
}
