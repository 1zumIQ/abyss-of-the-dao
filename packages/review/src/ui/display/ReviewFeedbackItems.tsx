'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Badge } from '@daoyuan/ui/badge';
import type { ReviewFeedbackV1 } from '@daoyuan/review/domain/feedback';

import { LocatorLink } from './LocatorLink';

/** A reviewer's precise feedback, each item with links to the submitted content it names. */
export function ReviewFeedbackItems({
  items,
  onContentNavigate,
}: Readonly<{
  items: readonly ReviewFeedbackV1[];
  onContentNavigate?(targetId: string): void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <ol className="c-review-findings">
      {items.map((item) => (
        <li className="c-review-finding" key={item.feedbackId}>
          <div className="c-review-finding__head">
            <Badge variant="destructive">{translateCopy("reviewdecision.manualReview")}</Badge>
            <code className="c-mono">{item.code}</code>
          </div>
          <p>{item.message}</p>
          <div className="c-review-locators">
            <LocatorLink
              locator={item.locator}
              onContentNavigate={onContentNavigate}
              prefix={translateCopy("reviewdecision.location")}
            />
            {item.relatedLocators.map((locator, index) => (
              <LocatorLink
                key={`${item.feedbackId}:related:${index}`}
                locator={locator}
                onContentNavigate={onContentNavigate}
                prefix={translateCopy("reviewdecision.related")}
              />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
