'use client';

import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

import { messages } from './messages';

/** Rows the set shows before it folds, read from `--lore-keys-rows` (2 by default). */
function foldRows(list: HTMLElement): number {
  const value = Number.parseInt(getComputedStyle(list).getPropertyValue('--lore-keys-rows'), 10);
  return Number.isFinite(value) && value > 0 ? value : 2;
}

/** Distinct row offsets of the set's laid-out items, top first. */
function rowTops(items: readonly HTMLElement[]): number[] {
  return [...new Set(items.map((item) => item.offsetTop))].sort((a, b) => a - b);
}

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
  const setRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const keysIdentity = keys.join('\u0000');
  // A fold belongs to the keywords and width it was measured for; a new entry
  // or a new width lays every keyword out again before folding.
  const measureKey = `${width}\u0001${keysIdentity}`;
  const [fold, setFold] = useState<Readonly<{ key: string; limit: number | null }> | null>(null);
  // `undefined` while measuring, `null` when every keyword fits.
  const limit = fold?.key === measureKey ? fold.limit : undefined;

  useLayoutEffect(() => {
    const set = setRef.current;
    if (!set || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    observer.observe(set);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const set = setRef.current;
    if (!set) return;
    const rows = foldRows(set);
    const items = [...set.querySelectorAll<HTMLElement>('[data-lore-key]')];
    if (limit === undefined) {
      const tops = rowTops(items);
      if (tops.length <= rows) {
        setFold({ key: measureKey, limit: null });
        return;
      }
      const lastTop = tops[rows - 1];
      const firstOverflow = items.findIndex((item) => item.offsetTop > lastTop!);
      // Leave room for the +N token at the end of the last allowed row.
      setFold({ key: measureKey, limit: Math.max(1, firstOverflow - 1) });
      return;
    }
    if (limit === null || open) return;
    // The +N token must not start a row of its own; give it one more slot if it did.
    const more = set.querySelector<HTMLElement>('[data-lore-keys-more]');
    const tops = rowTops([...items.filter((item) => !item.hidden), ...(more ? [more] : [])]);
    if (tops.length > rows && limit > 1) setFold({ key: measureKey, limit: limit - 1 });
  }, [limit, measureKey, open]);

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
