'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { CollapsibleText } from '@/shared/character/CollapsibleText';

import { messages } from './messages';

/** A Workshop entry's summary as a full-width fact of its facts grid, as the aliases show; none without a summary. */
export function WorkshopSummaryFact({ summary }: { summary: string }) {
  const t = useTranslations(messages);
  return summary ? (
    <div className="c-info-grid__alias">
      <dt>{t('summary')}</dt>
      <dd><CollapsibleText key={summary} text={summary} /></dd>
    </div>
  ) : null;
}
