'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import type { ReviewSubmissionDiffTransport } from '@daoyuan/review/domain';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';

export type ReviewDiffDisplayData = ReadonlyData<
  Omit<ReviewSubmissionDiffTransport, 'contentVersion' | 'conversions'>
> & Readonly<Pick<ReviewSubmissionDiffTransport, 'conversions'>>;

type ChangeKind = ReviewDiffDisplayData['entryChanges'][number]['kind'];

const KIND_GLYPH: Readonly<Record<ChangeKind, string>> = {
  added: '+',
  removed: '−',
  changed: '~',
};

const KIND_LABEL_KEYS = {
  added: 'kindLabel.added',
  removed: 'kindLabel.removed',
  changed: 'kindLabel.modified',
} as const satisfies Record<ChangeKind, string>;

export function KindGlyph({ kind }: Readonly<{ kind: ChangeKind }>) {
  const translateCopy = useTranslations(messages);
  return (
    <span className="c-review-entries__glyph" data-kind={kind}>
      <span aria-hidden="true">{KIND_GLYPH[kind]}</span>
      <span className="sr-only">{translateCopy(KIND_LABEL_KEYS[kind])}</span>
    </span>
  );
}

/** States how much of a section the bounded diff carries when it does not carry all of it. */
export function VisibilityNotice({ section, subject }: Readonly<{
  section: ReviewDiffDisplayData['sections']['entryChanges'];
  subject: string;
}>) {
  const translateCopy = useTranslations(messages);
  return section.truncated ? (
    <p className="c-review-compact__notice">
      {translateCopy("visibilitynotice.currentlyShowing")}{section.visibleCount} / {section.totalCount} {translateCopy("visibilitynotice.items")}{subject}{translateCopy("visibilitynotice.checkCompleteContentInItsIndividualSection")}</p>
  ) : null;
}
