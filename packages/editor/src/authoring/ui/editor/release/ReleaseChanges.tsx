'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { useMemo, useState } from 'react';

import { presentWorkshopAuthoringFailure } from '../../api/request';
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
  added: 'v2-op v2-op--add',
  changed: 'v2-op v2-op--change',
  removed: 'v2-op v2-op--remove',
};

function ChangeRow({ row }: Readonly<{ row: ReleaseChangeRow }>) {
  const translateCopy = useTranslations(messages);
  const opLabel = {
    added: translateCopy('releasechanges.added'),
    changed: translateCopy('releasechanges.changed'),
    removed: translateCopy('releasechanges.removed'),
  }[row.op];
  return (
    <li className="v2-change">
      <span className={OP_CLASS[row.op]} title={opLabel}>
        <span aria-hidden="true">{OP_GLYPH[row.op]}</span>
        <span className="sr-only">{opLabel}</span>
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <b className="v2-change__label" tabIndex={0}>{row.label}</b>
        </TooltipTrigger>
        <TooltipContent side="top">
          <span className="v2-picker__tip"><b>{row.label}</b><code>{row.path}</code></span>
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="v2-change__value" tabIndex={0}>{row.value}</span>
        </TooltipTrigger>
        <TooltipContent side="top">{row.value}</TooltipContent>
      </Tooltip>
    </li>
  );
}

export interface ReleaseChangesProps {
  draftId: string;
  projectionRevision: number | null;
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
  const category = categories?.find((item) => item.id === current) ?? null;
  const number = (value: number) => value.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
  const comparedVersion = diff?.baselinePackage?.version ?? baseVersion;
  const comparedLabel = comparedVersion
    ? translateCopy('releasechanges.latestRelease', { value1: comparedVersion })
    : translateCopy('versionsubmissionworkspace.firstPublication');

  let state: string | null = null;
  let stateWarning = false;
  if (projectionRevision === null) {
    state = translateCopy('versionsubmissionworkspace.saveToViewTheLatestDiff');
  } else if (!diff && diffState.isLoading) {
    state = translateCopy('versionsubmissionworkspace.generatingVersionDiff');
  } else if (!diff) {
    stateWarning = true;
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
    <section aria-labelledby="release-changes-title" className="v2-card c-panel v2-card--fill">
      <div className="v2-sec__head">
        <h4 id="release-changes-title">{translateCopy('releasechanges.title')}</h4>
        <HelpHint label={translateCopy('releasechanges.title')} size="compact">
          {translateCopy('releasechanges.help')}
        </HelpHint>
        <span className="v2-sec__aside">
          <span aria-label={translateCopy('versionsubmissionworkspace.comparisonVersion')} className="c-segmented" role="group">
            <button aria-pressed="true" className="c-segmented__item" type="button">{comparedLabel}</button>
          </span>
        </span>
      </div>
      <div className="v2-release-diff">
        <nav aria-label={translateCopy('releasechanges.categories')} className="v2-lib__rail">
          {RELEASE_CHANGE_CATEGORY_IDS.map((id) => {
            const total = categories?.find((item) => item.id === id)?.total;
            return (
              <button
                aria-current={current === id ? 'true' : undefined}
                className="v2-node"
                key={id}
                onClick={() => setCurrent(id)}
                type="button"
              >
                <span />
                <span className="v2-node__label">{releaseChangeCategoryLabel(id, locale)}</span>
                <small>{total === undefined ? '' : number(total)}</small>
              </button>
            );
          })}
        </nav>
        <div className="v2-release-diff__main">
          <div className="v2-lib__crumb">
            <span>{title}</span>
            {category ? (
              <span className="v2-lib__count">
                {category.total === 1
                  ? translateCopy('releasechanges.oneChange')
                  : translateCopy('releasechanges.changes', { value1: number(category.total) })}
              </span>
            ) : null}
          </div>
          {state !== null ? (
            <p className="v2-hint v2-changes__more" data-tone={stateWarning ? 'warning' : undefined} role="status">{state}</p>
          ) : category && category.rows.length === 0 ? (
            <p className="v2-hint v2-changes__more">{translateCopy('releasechanges.none')}</p>
          ) : category ? (
            <ul aria-label={title} className="v2-changes">
              {category.rows.map((row) => <ChangeRow key={row.key} row={row} />)}
            </ul>
          ) : null}
          {category && category.rows.length > 0 && category.rows.length < category.total ? (
            <p className="v2-hint v2-changes__more">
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
