'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { SearchX } from 'lucide-react';

import { workshopDataFailureKind } from '@daoyuan/workshop-client/data';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { Button } from '@daoyuan/ui/button';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { ReviewDataFailure } from '@daoyuan/review/ui/client/review-data-failure';
import type { ReviewPageCrumbs } from '@daoyuan/review/ui/review-page';
import { reviewDeskViewPath } from '@daoyuan/review/ui/routes';

import { messages } from './messages';

/** The crumb trail of a page under the review desk: the desk itself. */
export function reviewDeskCrumbs(locale: Locale): NonNullable<ReviewPageCrumbs> {
  return [{
    href: reviewDeskViewPath('waiting', 'all'),
    label: translate(messages, locale, 'reviewframe.reviewDesk'),
  }];
}

/**
 * A failed review read, drawn inside the review frame. A record that does not exist (an unknown
 * or withdrawn submission or publication) says so and leads back to the desk instead of leaving
 * the frame for the public not-found page; every other failure keeps the shared failure states.
 */
export function ReviewFrameFailure({
  error,
  missing,
  onRetry,
  returnTo,
  scopeLabel,
  fallbackTitle,
  contextDescription,
}: Readonly<{
  error: unknown;
  /** What the page says when its record is missing; without it, a 404 is an ordinary failure. */
  missing?: Readonly<{ title: string; description: string }>;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
  scopeLabel?: string;
  fallbackTitle?: string;
  contextDescription?: string;
}>) {
  const translateCopy = useTranslations(messages);
  if (missing && workshopDataFailureKind(error) === 'not_found') {
    return (
      <div aria-live="polite" role="alert">
        <StatePanel
          action={(
            <Button asChild variant="outline">
              <NavigationLink href={reviewDeskViewPath('waiting', 'all')}>
                {translateCopy('reviewframe.backToTheReviewDesk')}
              </NavigationLink>
            </Button>
          )}
          description={missing.description}
          eyebrow={scopeLabel ?? translateCopy('reviewframe.reviewDesk')}
          icon={<SearchX strokeWidth={1.5} />}
          title={missing.title}
        />
      </div>
    );
  }
  return (
    <ReviewDataFailure
      contextDescription={contextDescription}
      error={error}
      fallbackTitle={fallbackTitle}
      onRetry={onRetry}
      returnTo={returnTo}
      scopeLabel={scopeLabel}
    />
  );
}
