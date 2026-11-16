'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import Link from 'next/link';
import { type CSSProperties, memo, useEffect, useRef, useState } from 'react';
import { animationsSettled } from '@/shared/layout/animations-settled';
import { Check, Funnel } from 'lucide-react';
import { displayRealmLabel } from '@daoyuan/content/character/domain';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { cn } from '@daoyuan/ui/cn';
import { useRowFold } from '@/shared/layout/use-row-fold';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

/** What the grid shows of a character, in the builtin record's terms whatever its source. */
export type InfoGridCharacter = Readonly<{
  aliases: readonly string[];
  world: string;
  affiliation: string;
  realm?: string;
  realmTier: string;
  gender: string;
}>;

/** The facts that can filter the gallery to the characters that share them. */
export type InfoGridFacet = 'world' | 'affiliation' | 'realm';

/** Where each filterable fact leads: its gallery, filtered to it. A fact without one is plain text. */
export type InfoGridFilterHrefs = Readonly<Partial<Record<InfoGridFacet, string>>>;

/**
 * Filters the gallery the grid sits over to a fact's href in place, and says
 * whether it did. Given only where that gallery is open behind a Modal.
 */
export type InfoGridFilterInPlace = (href: string) => boolean;

const NEW_TAB_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;
/** How long a copied alias or a filtered fact says so. */
const CONFIRM_MS = 1600;

/**
 * A character's facts as one hairline panel: the aliases on the first row as
 * tokens that copy themselves, then world, faction and realm (with gender on
 * phones), each of which filters the gallery to it. Over its gallery the grid
 * filters it in place and confirms in the cell; elsewhere a fact opens the
 * filtered gallery. Long alias lists fold after two rows behind a +N token.
 */
export const InfoGrid = memo(function InfoGrid({
  character,
  filterHrefs,
  filterInPlace,
  openLinksInNewTab = false,
}: {
  character: InfoGridCharacter;
  filterHrefs?: InfoGridFilterHrefs;
  filterInPlace?: InfoGridFilterInPlace;
  openLinksInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const [filtered, setFiltered] = useState<InfoGridFacet | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const facets: readonly { facet: InfoGridFacet; label: string; value: string }[] = [
    { facet: 'world', label: t('world'), value: character.world },
    { facet: 'affiliation', label: t('affiliation'), value: character.affiliation || t('unknown') },
    { facet: 'realm', label: t('realm'), value: displayRealmLabel(character.realm, character.realmTier) },
  ];
  const filter = (facet: InfoGridFacet, href: string) => {
    if (!filterInPlace?.(href)) return;
    clearTimeout(timer.current);
    setFiltered(facet);
    timer.current = setTimeout(() => setFiltered(null), CONFIRM_MS);
  };

  return (
    <>
    <dl className="c-facts">
      <div className="c-facts__aliases">
        <dt>{t('aliases')}</dt>
        <dd>
          {character.aliases.length > 0
            ? <AliasTokens aliases={character.aliases} />
            : <span className="c-facts__empty">{t('noInformation')}</span>}
        </dd>
      </div>
      {facets.map(({ facet, label, value }) => {
        const href = filterHrefs?.[facet];
        const action = t('filterGallery', { p0: value });
        return (
          <div key={facet} className={cn('c-facts__cell', href && 'is-filter', filtered === facet && 'is-done')}>
            <dt>{label}</dt>
            <dd>
              {href && filterInPlace && !openLinksInNewTab ? (
                <button type="button" className="c-facts__value" aria-label={action} title={action} onClick={() => filter(facet, href)}>
                  <SearchHighlightedText text={value} />
                </button>
              ) : href ? (
                <Link
                  href={href as Route}
                  prefetch={false}
                  className="c-facts__value"
                  aria-label={action}
                  title={action}
                  {...(openLinksInNewTab ? NEW_TAB_PROPS : {})}
                >
                  <SearchHighlightedText text={value} />
                </Link>
              ) : (
                <span className="c-facts__value"><SearchHighlightedText text={value} /></span>
              )}
              {href ? (
                <span className="c-facts__act" aria-hidden="true">
                  <Funnel className="c-facts__icon c-facts__icon--idle" />
                  <Check className="c-facts__icon c-facts__icon--done" strokeWidth={2.25} />
                  <span className="c-facts__act-text">{t('filtered')}</span>
                </span>
              ) : null}
            </dd>
          </div>
        );
      })}
      <div className="c-facts__cell c-facts__gender">
        <dt>{t('gender')}</dt>
        <dd><SearchHighlightedText text={character.gender} /></dd>
      </div>
    </dl>
    {/* A polite live region: the cell's own confirmation is decoration. */}
    <span className="sr-only" aria-live="polite" data-testid="fact-filter-status">{filtered === null ? '' : t('filtered')}</span>
    </>
  );
});

/** The aliases as tokens: a tap copies one and a check confirms it in place; past two rows the rest fold behind +N. */
function AliasTokens({ aliases }: { aliases: readonly string[] }) {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  // Opening reveals the folded aliases once; see animationsSettled.
  const [revealing, setRevealing] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { ref, limit } = useRowFold<HTMLUListElement>({
    rowsProperty: '--facts-alias-rows',
    itemSelector: '[data-fact-alias]',
    moreSelector: '[data-fact-aliases-more]',
    identity: aliases.join('\u0000'),
    open,
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = (alias: string, index: number) => {
    void writeClipboardText(alias, { operation: 'copy-character-alias' }).then((result) => {
      if (!result.ok) return;
      clearTimeout(timer.current);
      setCopied(index);
      timer.current = setTimeout(() => setCopied(null), CONFIRM_MS);
    });
  };
  const hiddenCount = typeof limit === 'number' ? aliases.length - limit : 0;

  return (
    <>
      <ul
        ref={ref}
        className="c-facts__alias-list"
        data-measured={limit === undefined ? undefined : 'true'}
        data-open={open ? 'true' : undefined}
        data-revealing={revealing ? 'true' : undefined}
        onAnimationEnd={revealing ? (event) => {
          if (animationsSettled(event.currentTarget)) setRevealing(false);
        } : undefined}
      >
        {aliases.map((alias, index) => (
          <li
            key={alias + index}
            data-fact-alias=""
            data-folded={typeof limit === 'number' && index >= limit ? 'true' : undefined}
            hidden={!open && typeof limit === 'number' && index >= limit}
            style={{ '--k': typeof limit === 'number' ? Math.max(0, index - limit) : 0 } as CSSProperties}
          >
            <button
              type="button"
              className={cn('c-facts__alias', copied === index && 'is-done')}
              aria-label={t('copyAlias', { p0: alias })}
              title={t('copyAliasHint')}
              onClick={() => copy(alias, index)}
            >
              <span className="c-facts__alias-text"><SearchHighlightedText text={alias} /></span>
              {/* "Copied" stacks in the alias's own cell, so the token keeps its width; the status below says it too. */}
              <span className="c-facts__alias-done" aria-hidden="true">
                <Check className="c-facts__icon c-facts__icon--done" strokeWidth={2.25} />
                {t('aliasCopied')}
              </span>
            </button>
          </li>
        ))}
        {hiddenCount > 0 || open ? (
          <li>
            <button
              type="button"
              className="c-facts__alias-more"
              data-fact-aliases-more=""
              aria-expanded={open}
              aria-label={open ? t('collapse') : t('showAllAliases', { p0: aliases.length })}
              onClick={() => {
                setRevealing(!open);
                setOpen(!open);
              }}
            >
              {open ? t('collapse') : `+${hiddenCount}`}
            </button>
          </li>
        ) : null}
      </ul>
      {/* A polite live region, not a status role: the Modal's own status says what a share did. */}
      <span className="sr-only" aria-live="polite" data-testid="alias-copy-status">{copied === null ? '' : t('aliasCopied')}</span>
    </>
  );
}
