'use client';

import { type CSSProperties, useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';
import { useRowFold } from '@/shared/layout/use-row-fold';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { animationsSettled } from '@/shared/layout/animations-settled';

import { messages } from './messages';

/**
 * A Lore entry's keywords as one compact wrapping set: a label with the count,
 * the entry's own name first in gold, then hairline tokens. Past its fold rows
 * the rest wait behind a +N token that opens them in place. The fold point is
 * measured from the layout, so +N always ends the last allowed row.
 *
 * The Lore page and the Lore Modal draw the same set under their own class
 * names; the Modal's +N token also carries its open label ("Show fewer"), and its name follows.
 */
const KEYWORD_SET_CLASSES = {
  page: {
    set: 'c-lore-keys',
    label: 'c-lore-keys__label',
    count: 'c-lore-keys__count',
    list: 'c-lore-keys__list',
    key: 'c-lore-keys__key',
    moreItem: 'c-lore-keys__more-item',
    more: 'c-lore-keys__more',
    empty: 'c-lore-keys__empty',
  },
  modal: {
    set: 'c-lore__keys',
    label: 'c-lore__keys-label',
    count: 'c-lore__keys-count',
    list: 'c-lore__keys-list',
    key: 'c-lore__key',
    moreItem: 'c-lore__keys-more-item',
    more: 'c-lore__keys-more',
    empty: 'c-lore__keys-empty',
  },
} as const;

export function LoreKeywordSet({
  keys,
  title,
  className,
  variant = 'page',
}: {
  keys: readonly string[];
  title: string;
  className?: string;
  variant?: keyof typeof KEYWORD_SET_CLASSES;
}) {
  const t = useTranslations(messages);
  const classes = KEYWORD_SET_CLASSES[variant];
  const modal = variant === 'modal';
  const [open, setOpen] = useState(false);
  // Opening reveals the folded keywords once; see animationsSettled.
  const [revealing, setRevealing] = useState(false);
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
      className={cn(classes.set, className)}
      data-measured={limit === undefined ? undefined : 'true'}
      data-open={open ? 'true' : undefined}
      data-revealing={revealing ? 'true' : undefined}
      onAnimationEnd={revealing ? (event) => {
        if (animationsSettled(event.currentTarget)) setRevealing(false);
      } : undefined}
    >
      <span className={classes.label} aria-hidden="true">
        {t('keywords')}
        <span className={classes.count}>{keys.length}</span>
      </span>
      {keys.length ? (
        <ul className={classes.list} aria-label={t('entryKeywordCount', { count: keys.length })}>
          {keys.map((key, index) => {
            const folded = typeof limit === 'number' && index >= limit;
            return (
              <li
                key={key + index}
                className={cn(classes.key, key === title && 'is-primary')}
                data-lore-key=""
                data-folded={folded ? 'true' : undefined}
                hidden={!open && folded}
                style={{ '--k': typeof limit === 'number' ? Math.max(0, index - limit) : 0 } as CSSProperties}
              >
                <SearchHighlightedText text={key} />
              </li>
            );
          })}
          {hiddenCount > 0 || open ? (
            <li className={classes.moreItem}>
              <button
                type="button"
                className={classes.more}
                data-lore-keys-more=""
                aria-expanded={open}
                aria-label={open ? t('showFewerKeywords') : t('showAllKeywords', { count: keys.length })}
                onClick={() => {
                  setRevealing(!open);
                  setOpen(!open);
                }}
              >
                {modal ? (
                  <>
                    <span className="c-lore__when-closed">{`+${hiddenCount}`}</span>
                    <span className="c-lore__when-open">{t('showFewerKeywords')}</span>
                  </>
                ) : open ? t('showFewerKeywords') : `+${hiddenCount}`}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <span className={classes.empty}>{t('noInformation')}</span>
      )}
    </div>
  );
}
