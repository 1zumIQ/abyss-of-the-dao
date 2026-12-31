'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
import type { useDraftView } from '../data/draft-view';
import { retryRead } from '../data/retry-read';
import { messages } from './messages';
import type { ReleaseChangeOp, ReleaseChangeRow } from './release-changes';

const OP_GLYPH: Readonly<Record<ReleaseChangeOp, string>> = {
  added: '+',
  changed: '~',
  removed: '−',
};

const OP_CLASS: Readonly<Record<ReleaseChangeOp, string>> = {
  added: 'c-op c-op--add',
  changed: 'c-op c-op--change',
  removed: 'c-op c-op--remove',
};

function ChangeRow({ row }: Readonly<{ row: ReleaseChangeRow }>) {
  const translateCopy = useTranslations(messages);
  const opLabel = {
    added: translateCopy('releasechanges.added'),
    changed: translateCopy('releasechanges.changed'),
    removed: translateCopy('releasechanges.removed'),
  }[row.op];
  return (
    <li className="c-change">
      <span className={OP_CLASS[row.op]} title={opLabel}>
        <span aria-hidden="true">{OP_GLYPH[row.op]}</span>
        <span className="sr-only">{opLabel}</span>
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          {row.href
            ? <NavigationLink className="c-change__label" href={row.href}>{row.label}</NavigationLink>
            : <b className="c-change__label" tabIndex={0}>{row.label}</b>}
        </TooltipTrigger>
        <TooltipContent side="top">
          <span className="c-picker__tip"><b>{row.label}</b><code>{row.path}</code></span>
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="c-change__value" tabIndex={0}>{row.value}</span>
        </TooltipTrigger>
        <TooltipContent side="top">{row.value}</TooltipContent>
      </Tooltip>
    </li>
  );
}

/** The listed rows of one group, and how many it has when that is more. */
export function ChangeList({ title, rows, total }: Readonly<{
  title: string;
  rows: readonly ReleaseChangeRow[];
  /** The number of all rows, or its text when only a lower bound is known. */
  total: number | string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  if (rows.length === 0) return <p className="c-hint c-changes__more">{translateCopy('releasechanges.none')}</p>;
  return (
    <>
      <ul aria-label={title} className="c-changes">
        {rows.map((row) => <ChangeRow key={row.key} row={row} />)}
      </ul>
      {rows.length === total ? null : (
        <p className="c-hint c-changes__more">
          {translateCopy('releasechanges.showing', {
            value1: rows.length.toLocaleString(locale),
            value2: total.toLocaleString(locale),
            value3: title,
          })}
        </p>
      )}
    </>
  );
}

/** What stands in for a view of the saved Draft that has no data yet. */
export function DraftViewStatus({ view, saved, loading, failure, operation }: Readonly<{
  view: Pick<ReturnType<typeof useDraftView>, 'error' | 'isLoading' | 'isValidating'> & Readonly<{ mutate: () => Promise<unknown> }>;
  saved: boolean;
  loading: string;
  failure: (error: unknown) => string;
  operation: string;
}>) {
  const translateCopy = useTranslations(messages);
  const failed = saved && !view.isLoading;
  return (
    <div className="c-hint c-changes__more" data-tone={failed ? 'warning' : undefined} role="status">
      <p>{failed ? failure(view.error) : saved ? loading : translateCopy('versionsubmissionworkspace.saveToViewTheLatestDiff')}</p>
      {failed ? (
        <>
          <AuthoringFailureReport error={view.error} operation={operation} />
          <Button disabled={view.isValidating} onClick={() => { retryRead(() => view.mutate()); }} size="sm" type="button" variant="link">
            {translateCopy('commonrelationshortcut.retry')}
          </Button>
        </>
      ) : null}
    </div>
  );
}
