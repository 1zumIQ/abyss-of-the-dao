'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';
import { cn } from '@daoyuan/ui/cn';
import { CollapsibleText } from '@/shared/character/CollapsibleText';

import { LoreKeywordSet } from './LoreKeywordSet';
import { loreEntryView, type LoreEntrySource } from './lore-source';

/**
 * A Lore entry's facts: its keywords as one compact set, then a Workshop
 * entry's summary, which a Lore page shows nowhere else. Entry numbers are
 * not shown; they carry nothing a reader can use. Nothing renders when the
 * entry has neither.
 */
export function LoreEntryFacts({
  source,
  className,
}: {
  source: LoreEntrySource;
  className?: string;
}) {
  const t = useTranslations(modalMessages);
  const { keys, title } = loreEntryView(source);
  const summary = source.kind === 'workshop' ? source.workshop.document.summary : '';
  // An entry with neither keywords nor a summary shows no facts at all.
  if (!keys.length && !summary) return null;
  return (
    <div className={cn('c-lore-facts', className)}>
      {keys.length ? <LoreKeywordSet keys={keys} title={title} /> : null}
      {summary ? (
        <dl className="c-info-grid c-lore-facts__summary">
          <div className="c-info-grid__alias">
            <dt>{t('entryDescription')}</dt>
            <dd><CollapsibleText key={summary} text={summary} /></dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
