'use client';

import { type CSSProperties, useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';
import { useRowFold } from '@/shared/layout/use-row-fold';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

import { messages } from './messages';

/**
 * A Lore entry's keywords as one compact wrapping set: a label with the count,
 * the entry's own name first in gold, then hairline tokens. Past its fold rows
 * the rest wait behind a +N token that opens them in place. The fold point is
 * measured from the layout, so +N always ends the last allowed row.
 */
export function LoreKeywordSet({
  keys,
  title,
  className,
}: {
  keys: readonly string[];
  title: string;
  className?: string;
}) {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const { ref: setRef, limit } = useRowFold<HTMLDivElement>({
    rowsProperty: '--lore-keys-rows',
    itemSelector: '[data-lore-key]',
    moreSelector: '[data-lore-keys-more]',
    identity: keys.join('\u0000'),
    open,
  });

  const hiddenCount = typeof limit === 'number' ? keys.length - limit : 0;

  return (
    <div
      ref={setRef}
      className={cn('c-lore-keys', className)}
      data-measured={limit === undefined ? undefined : 'true'}
      data-open={open ? 'true' : undefined}
    >
      <span className="c-lore-keys__label" aria-hidden="true">
        {t('keywords')}
        <span className="c-lore-keys__count">{keys.length}</span>
      </span>
      {keys.length ? (
        <ul className="c-lore-keys__list" aria-label={t('entryKeywordCount', { count: keys.length })}>
          {keys.map((key, index) => (
            <li
              key={key + index}
              className={cn('c-lore-keys__key', key === title && 'is-primary')}
              data-lore-key=""
              hidden={!open && typeof limit === 'number' && index >= limit}
              style={{ '--k': typeof limit === 'number' ? Math.max(0, index - limit) : 0 } as CSSProperties}
            >
              <SearchHighlightedText text={key} />
            </li>
          ))}
          {hiddenCount > 0 || open ? (
            <li className="c-lore-keys__more-item">
              <button
                type="button"
                className="c-lore-keys__more"
                data-lore-keys-more=""
                aria-expanded={open}
                aria-label={open ? t('showFewerKeywords') : t('showAllKeywords', { count: keys.length })}
                onClick={() => setOpen((value) => !value)}
              >
                {open ? t('showFewerKeywords') : `+${hiddenCount}`}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <span className="c-lore-keys__empty">{t('noInformation')}</span>
      )}
    </div>
  );
}
