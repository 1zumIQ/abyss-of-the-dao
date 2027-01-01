'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { useMemo, useState } from 'react';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import type { useDraftDiffProjection } from '../data/release-data';
import { ChangeList, DraftViewStatus } from './ChangeList';
import {
  RELEASE_CHANGE_CATEGORY_IDS,
  releaseChangeCategories,
  releaseChangeCategoryLabel,
  type ReleaseChangeCategoryId,
} from './release-changes';
import { messages } from './messages';
import { UpdateChanges } from './UpdateChanges';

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
  const [current, setCurrent] = useState<ReleaseChangeCategoryId | 'update'>('work');
  const projection = diffState.data;
  const categories = useMemo(
    () => (projection ? releaseChangeCategories(projection.diff, projection.entryLabels, locale) : null),
    [projection, locale],
  );
  const category = current === 'update' ? null : categories?.[current] ?? null;
  const number = (value: number) => value.toLocaleString(locale);
  const comparedLabel = baseVersion
    ? translateCopy('releasechanges.latestRelease', { value1: baseVersion })
    : translateCopy('versionsubmissionworkspace.firstPublication');

  const describeFailure = (error: unknown) => (
    error instanceof WorkshopDataError && (error.status === 404 || error.status === 422)
      ? translateCopy('versionsubmissionworkspace.theDiffCouldNotBeGeneratedCheckTheDraft')
      : presentWorkshopAuthoringFailure(error, translateCopy('versionsubmissionworkspace.theVersionDiffCouldNotBeGenerated'), locale)
  );

  const title = current === 'update' ? translateCopy('updatechanges.title') : releaseChangeCategoryLabel(current, locale);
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
          {baseVersion ? (
            <button
              aria-current={current === 'update' ? 'true' : undefined}
              className="c-node"
              onClick={() => setCurrent('update')}
              type="button"
            >
              <span />
              <span className="c-node__label">{translateCopy('updatechanges.title')}</span>
            </button>
          ) : null}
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
          {current === 'update' ? (
            <UpdateChanges draftId={draftId} revision={projectionRevision} />
          ) : category ? (
            <ChangeList rows={category.rows} title={title} total={category.total} />
          ) : (
            <DraftViewStatus
              failure={describeFailure}
              loading={translateCopy('versionsubmissionworkspace.generatingVersionDiff')}
              operation="get_draft_diff"
              saved={projectionRevision !== null}
              view={diffState}
            />
          )}
        </div>
      </div>
    </section>
  );
}
