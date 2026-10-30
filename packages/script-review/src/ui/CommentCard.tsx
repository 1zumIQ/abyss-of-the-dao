'use client';

import { Fragment, useId } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { SafeMarkdown } from '@daoyuan/registry/ui/SafeMarkdown';
import type {
  ScriptReviewCommentView,
  ScriptReviewMarkedText,
} from '@daoyuan/script-review/domain/report-view';

import { scriptReviewMessages } from './messages';

/** Report prose never shows images. */
export const NO_IMAGES: readonly string[] = [];

/** Untrusted text as escaped React text, each hidden character as a visible marker. */
function MarkedText({ text }: Readonly<{ text: ScriptReviewMarkedText }>) {
  return text.segments.map((segment, index) => (
    // Segments never reorder, so their position is their identity.
    <Fragment key={index}>
      {segment.hidden ? <mark className="c-script-review-hidden">{segment.text}</mark> : segment.text}
    </Fragment>
  ));
}

/**
 * One tool or Agent comment beside its stored snippet. Title and snippet are
 * escaped text; the explanation is safe Markdown without images or raw HTML,
 * whose local links reach only this comment's own headings.
 */
export function CommentCard({
  attemptId,
  comment,
}: Readonly<{ attemptId: string; comment: ScriptReviewCommentView }>) {
  const t = useTranslations(scriptReviewMessages);
  const titleId = useId();
  const { location, view } = comment;
  return (
    <article aria-labelledby={titleId} className="c-script-review-comment" data-risk={comment.riskLevel}>
      <header className="c-script-review-comment__head">
        <span className="c-script-review-comment__risk">{t(`risk.${comment.riskLevel}`)}</span>
        <p className="c-script-review-comment__title" id={titleId}><MarkedText text={comment.title} /></p>
      </header>
      <p className="c-script-review-comment__meta">
        <span>{view.kind === 'original' ? t('view.original') : t('view.derived', { id: view.derivedViewId })}</span>
        <span>{t('comment.location', location)}</span>
        <span>{t('comment.reportedBy', { source: t(`comment.source.${comment.source}`) })}</span>
        <span>{t(`comment.${comment.evidence}`)}</span>
      </p>
      {comment.title.flagged || comment.snippet.flagged ? (
        <p className="c-workshop-notice" data-tone="warning">{t('comment.hidden')}</p>
      ) : null}
      {/* Focusable so keyboard users can scroll a long snippet. */}
      <pre aria-label={t('comment.snippet')} className="c-script-review-comment__snippet" role="group" tabIndex={0}>
        <code><MarkedText text={comment.snippet} /></code>
      </pre>
      <SafeMarkdown
        allowedImageUrls={NO_IMAGES}
        fragmentIdPrefix={`script-review-${attemptId}-comment-${comment.index}-`}
        source={comment.explanation}
      />
    </article>
  );
}
