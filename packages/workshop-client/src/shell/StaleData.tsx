'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { TriangleAlert } from 'lucide-react';
import { workshopDataFailureDetails } from './client-http';
import { FailureDetails } from './FailureDetails';
import { messages } from './messages';


import { useEffect, useId, useRef, type ReactNode } from 'react';

import { Button } from '@daoyuan/ui/button';

/**
 * A failed refresh keeps the last content readable and pauses its actions; clearing the error resumes
 * it without remounting. A warning note above the content says how old it is and offers a retry and
 * the failed read's copyable details.
 */
export function StaleData({
  children,
  error,
  description,
  legend,
  onRetry,
  subject,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  /** What the failed refresh pauses, in one sentence: "Refreshing failed, so unlisting is paused until it works." */
  description?: string;
  legend?: string;
  onRetry: () => void | Promise<unknown>;
  /** What the note says is showing, as in "Showing the list from 9:41 AM". */
  subject?: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const active = Boolean(error);
  description ??= translateCopy("stalenote.refreshingFailed");
  legend ??= translateCopy("workshopstaledata.outdatedDataRelatedActionsArePaused");
  subject ??= translateCopy("stalenote.data");
  const descriptionId = useId();
  // The last time fresh content was on screen; a refresh that fails reports it as the content's age.
  const freshAt = useRef<Date | null>(null);
  useEffect(() => {
    if (!active) freshAt.current = new Date();
  });
  // Read once the content stops being fresh. Content that arrived already stale has no known age, so
  // the note leaves the time out.
  const shownFrom = active ? freshAt.current : null;
  const time = shownFrom
    ? new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(shownFrom)
    : null;

  return (
    <>
      <div className={active ? 'c-workshop-stale-data__status' : 'c-workshop-stale-data__status c-workshop-stale-data__status--idle'}>
        <div className={active ? 'c-workshop-note' : undefined} data-tone="warning">
          {active ? <TriangleAlert aria-hidden="true" className="c-workshop-note__icon" /> : null}
          <div className="c-workshop-note__text">
            {/* Mounted while idle, so assistive technology announces the note when it appears. */}
            <span id={descriptionId} role="status">
              {active ? <>
                {time ? <>{translateCopy("stalenote.showingFrom", { subject, time })} </> : null}
                {description}
              </> : null}
            </span>
            {active ? <FailureDetails {...workshopDataFailureDetails(error)} line /> : null}
          </div>
          {active ? (
            <Button onClick={() => { void onRetry(); }} size="sm" type="button" variant="outline">
              {translateCopy("stalenote.retry")}
            </Button>
          ) : null}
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
