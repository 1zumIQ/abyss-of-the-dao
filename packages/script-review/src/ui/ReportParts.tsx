'use client';

import { useId, useMemo, type ReactNode } from 'react';

import { useLocale } from '@daoyuan/i18n/react';
import type { ScriptReviewCommentView } from '@daoyuan/script-review/domain/report-view';

/** Report prose never shows images. */
export const NO_IMAGES: readonly string[] = [];

export const RISK_BADGES = {
  high: 'destructive',
  medium: 'warning',
  low: 'info',
} as const satisfies Record<ScriptReviewCommentView['riskLevel'], 'destructive' | 'warning' | 'info'>;

/** Routing scores in `[0, 1]`, never shown as percentages that read as calibrated probabilities. */
export function useScoreFormat(minimumFractionDigits = 0, maximumFractionDigits = 4): (score: number) => string {
  const { locale } = useLocale();
  return useMemo(
    () => new Intl.NumberFormat(locale, { minimumFractionDigits, maximumFractionDigits }).format,
    [locale, minimumFractionDigits, maximumFractionDigits],
  );
}

/** Recorded English text from the analysis, shown verbatim in every locale. */
export function RecordedText({ text }: Readonly<{ text: string }>) {
  return <span lang="en">{text}</span>;
}

/** Names a script by its entry ID, after its author-written name when one is supplied. */
export function ScriptIdentity({ entryId, name }: Readonly<{ entryId: string; name: string | null }>) {
  return (
    <>
      {name === null ? null : <><bdi>{name}</bdi>{' '}</>}
      <code className="c-mono">{entryId}</code>
    </>
  );
}

export function Section({ heading, children }: Readonly<{ heading: ReactNode; children: ReactNode }>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="c-script-review__section">
      <h4 className="c-script-review__heading" id={headingId}>{heading}</h4>
      {children}
    </section>
  );
}

/**
 * One labelled analysis section: a workspace card in columns, unboxed when
 * stacked. Only the main comments body scrolls; `description` sits beside the title.
 */
export function ReportCard({ heading, description = null, children }: Readonly<{
  heading: string;
  description?: ReactNode;
  children: ReactNode;
}>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="c-workshop-overlay__card">
      <div className="c-workshop-overlay__header">
        <h3 className="c-workshop-overlay__card-title" id={headingId}>{heading}</h3>
        {description === null ? null : <div className="c-workshop-overlay__description">{description}</div>}
      </div>
      <div className="c-workshop-overlay__body c-scroll-region">{children}</div>
    </section>
  );
}
