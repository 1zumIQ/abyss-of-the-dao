'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { useMemo, useState } from 'react';

import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { retryRead } from '../data/retry-read';
import type { useDraftDiffProjection } from '../data/release-data';
import {
  RELEASE_CHANGE_CATEGORY_IDS,
  releaseChangeCategories,
  releaseChangeCategoryLabel,
  type ReleaseChangeCategoryId,
  type ReleaseChangeOp,
  type ReleaseChangeRow,
} from './release-changes';
import { messages } from './messages';
import { useReleaseEntryLabels } from './use-release-entry-labels';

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
          <b className="c-change__label" tabIndex={0}>{row.label}</b>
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

export interface ReleaseChangesProps {
  draftId: string;
  projectionRevision: number | null;
  /** The release the Draft builds on, which the diff compares with; the page header reads the same one. */
  baseVersion: string | null;
  diffState: ReturnType<typeof useDraftDiffProjection>;
}

/** "Changes in this version": category rail, then the bounded change list of the open category. */
export function ReleaseChanges({
  draftId,
  projectionRevision,
  baseVersion,
  diffState,
}: ReleaseChangesProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [current, setCurrent] = useState<ReleaseChangeCategoryId>('work');
  const diff = diffState.data?.diff ?? null;
  const entryLabels = useReleaseEntryLabels(
    draftId,
    diffState.data?.revision ?? null,
    (diff?.entryChanges.length ?? 0) > 0,
  );
  const categories = useMemo(
    () => (diff ? releaseChangeCategories(diff, entryLabels, locale) : null),
    [diff, entryLabels, locale],
  );
  const category = categories?.[current] ?? null;
  const number = (value: number) => value.toLocaleString(locale);
  const comparedLabel = baseVersion
    ? translateCopy('releasechanges.latestRelease', { value1: baseVersion })
    : translateCopy('versionsubmissionworkspace.firstPublication');

  let state: string | null = null;
  let unavailable = false;
  if (projectionRevision === null) {
    state = translateCopy('versionsubmissionworkspace.saveToViewTheLatestDiff');
  } else if (!diff && diffState.isLoading) {
    state = translateCopy('versionsubmissionworkspace.generatingVersionDiff');
  } else if (!diff) {
    unavailable = true;
    state = diffState.error instanceof WorkshopDataError
      && (diffState.error.status === 404 || diffState.error.status === 422)
      ? translateCopy('versionsubmissionworkspace.theDiffCouldNotBeGeneratedCheckTheDraft')
      : presentWorkshopAuthoringFailure(
          diffState.error,
          translateCopy('versionsubmissionworkspace.theVersionDiffCouldNotBeGenerated'),
          locale,
        );
  }

  const title = releaseChangeCategoryLabel(current, locale);
  return (
    <section aria-labelledby="release-changes-title" className="c-card c-panel c-card--fill">
      <div className="c-sec__head">
        <h4 id="release-changes-title">{translateCopy('releasechanges.title')}</h4>
        <HelpHint label={translateCopy('releasechanges.title')} size="compact">
          {translateCopy('releasechanges.help')}
        </HelpHint>
        <span className="c-sec__aside">
          <span aria-label={translateCopy('versionsubmissionworkspace.comparisonVersion')} className="c-segmented" role="group">
            <button aria-pressed="true" className="c-segmented__item" type="button">{comparedLabel}</button>
          </span>
        </span>
      </div>
      <div className="c-release-diff">
        <nav aria-label={translateCopy('releasechanges.categories')} className="c-lib__rail">
          {RELEASE_CHANGE_CATEGORY_IDS.map((id) => {
            const total = categories?.[id].total;
            return (
              <button
                aria-current={current === id ? 'true' : undefined}
                className="c-node"
                key={id}
                onClick={() => setCurrent(id)}
                type="button"
              >
                <span />
                <span className="c-node__label">{releaseChangeCategoryLabel(id, locale)}</span>
                <small>{total === undefined ? '' : number(total)}</small>
              </button>
            );
          })}
        </nav>
        <div className="c-release-diff__main">
          <div className="c-lib__crumb">
            <span>{title}</span>
            {category ? (
              <span className="c-lib__count">
                {category.total === 1
                  ? translateCopy('releasechanges.oneChange')
                  : translateCopy('releasechanges.changes', { value1: number(category.total) })}
              </span>
            ) : null}
          </div>
          {state !== null ? (
            <div className="c-hint c-changes__more" data-tone={unavailable ? 'warning' : undefined} role="status">
              <p>{state}</p>
              {unavailable ? (
                <>
                  <AuthoringFailureReport error={diffState.error} operation="get_draft_diff" />
                  <Button disabled={diffState.isValidating} onClick={() => { retryRead(() => diffState.mutate()); }} size="sm" type="button" variant="link">
                    {translateCopy('commonrelationshortcut.retry')}
                  </Button>
                </>
              ) : null}
            </div>
          ) : category && category.rows.length === 0 ? (
            <p className="c-hint c-changes__more">{translateCopy('releasechanges.none')}</p>
          ) : category ? (
            <ul aria-label={title} className="c-changes">
              {category.rows.map((row) => <ChangeRow key={row.key} row={row} />)}
            </ul>
          ) : null}
          {category && category.rows.length > 0 && category.rows.length < category.total ? (
            <p className="c-hint c-changes__more">
              {translateCopy('releasechanges.showing', {
                value1: number(category.rows.length),
                value2: number(category.total),
                value3: title,
              })}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
