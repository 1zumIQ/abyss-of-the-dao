'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { Badge } from '@daoyuan/ui/badge';

/** Whether the displayed board is closed for good or still collecting applause. */
export type RankingsBoardStatus = 'final' | 'inProgress';

/**
 * Board hero in the reader-panel vocabulary shared with the fortune and
 * changelog pages: eyebrow badges, serif title, introduction and the ✦
 * separator. On mobile the shell top bar owns the title, so CSS hides it.
 */
export function RankingsBoardMasthead({ status }: { status?: RankingsBoardStatus }) {
  const t = useTranslations(messages);
  return (
    <>
      <div className="c-character-detail__hero c-rankings-board__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1>{t('rankings')}</h1>
          </div>
          <p>{t('rankingsIntroduction')}</p>
        </div>
        <div className="c-character-detail__meta-badges c-rankings-board__hero-badges">
          <Badge variant="secondary">{t('readerApplause')}</Badge>
          {status ? (
            <Badge variant="outline" className="c-rankings-board__status" data-status={status}>
              {status === 'inProgress' ? t('inProgress') : t('finalResults')}
            </Badge>
          ) : null}
        </div>
      </div>
      <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
        <div className="c-character-detail__separator-line" />
        <span className="c-character-detail__separator-icon">✦</span>
        <div className="c-character-detail__separator-line" />
      </div>
    </>
  );
}
