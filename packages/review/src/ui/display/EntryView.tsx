'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import type {
  ReviewSubmissionEntryRawTransport,
} from '@daoyuan/review/domain';

import { reviewSubmissionEntryApiPath } from '@daoyuan/review/ui/routes';

import { reviewEntryKind } from '../kinds';
import { formatStructuredValue } from './format';
import { ReplacementEntryView } from './ReplacementEntryView';

export interface EntryViewProps {
  submissionId: string;
  entry: ReviewSubmissionEntryRawTransport;
}

/**
 * Read-only structured preview of a submitted entry. Author text is only ever
 * rendered as escaped React text (script info as sanitized Markdown without
 * images); script code is never executed. Content that does not match the
 * known schema falls back to a visible raw JSON view instead of a blank card.
 * An in-place replacement shows its target and what its patch makes of it.
 */
export function EntryView({ entry, submissionId }: EntryViewProps) {
  if (entry.operation === 'replace') {
    return <ReplacementEntryView entry={entry} submissionId={submissionId} />;
  }
  return <AddedEntryView entry={entry} submissionId={submissionId} />;
}

function AddedEntryView({
  entry,
  submissionId,
}: Readonly<{ entry: Extract<EntryViewProps['entry'], Readonly<{ operation: 'add' }>>; submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const detail = reviewEntryKind(entry.type).detail(entry, submissionId);
  return (
    <>
      {detail === null ? (
        <>
          <p className="c-workshop-notice" data-tone="warning">
            {translateCopy("reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing")}</p>
          <pre className="c-review-source">
            <code>{formatStructuredValue(entry.content)}</code>
          </pre>
        </>
      ) : (
        <>
          {detail}
          <details className="c-disclosure c-disclosure--boxed">
            <summary>{translateCopy("reviewentryview.rawJson")}</summary>
            <div className="c-disclosure__body">
              <pre className="c-review-source">
                <code>{formatStructuredValue(entry.content)}</code>
              </pre>
            </div>
          </details>
        </>
      )}
      <div>
        <a
          href={reviewSubmissionEntryApiPath(submissionId, entry.entryId)}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("reviewentryview.openCompleteEntryJson")}</a>
      </div>
    </>
  );
}
