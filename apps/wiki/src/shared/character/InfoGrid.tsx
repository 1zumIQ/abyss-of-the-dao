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

const NEW_TAB_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;
/** How long a copied alias says so. */
const COPIED_MS = 1600;

/**
 * A character's facts as one hairline panel: the aliases on the first row as
 * tokens that copy themselves, then world, faction and realm (with gender on
 * phones), each of which opens the gallery filtered to it. Long alias lists
 * fold after two rows behind a +N token.
 */
export const InfoGrid = memo(function InfoGrid({
  character,
  filterHrefs,
  openLinksInNewTab = false,
}: {
  character: InfoGridCharacter;
  filterHrefs?: InfoGridFilterHrefs;
  openLinksInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const facets: readonly { facet: InfoGridFacet; label: string; value: string }[] = [
    { facet: 'world', label: t('world'), value: character.world },
    { facet: 'affiliation', label: t('affiliation'), value: character.affiliation || t('unknown') },
    { facet: 'realm', label: t('realm'), value: displayRealmLabel(character.realm, character.realmTier) },
  ];

  return (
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
        return (
          <div key={facet} className={cn('c-facts__cell', href && 'is-filter')}>
            <dt>{label}</dt>
            <dd>
              {href ? (
                <Link
                  href={href as Route}
                  prefetch={false}
                  className="c-facts__value"
                  aria-label={t('filterGalleryBy', { p0: label, p1: value })}
                  title={t('filterGalleryBy', { p0: label, p1: value })}
                  {...(openLinksInNewTab ? NEW_TAB_PROPS : {})}
                >
                  <SearchHighlightedText text={value} />
                </Link>
              ) : (
                <span className="c-facts__value"><SearchHighlightedText text={value} /></span>
              )}
              {href ? <Funnel aria-hidden="true" className="c-facts__filter-mark" /> : null}
            </dd>
          </div>
        );
      })}
      <div className="c-facts__cell c-facts__gender">
        <dt>{t('gender')}</dt>
        <dd><span className="c-facts__value"><SearchHighlightedText text={character.gender} /></span></dd>
      </div>
    </dl>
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
      timer.current = setTimeout(() => setCopied(null), COPIED_MS);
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
              className={cn('c-facts__alias', copied === index && 'is-copied')}
              aria-label={t('copyAlias', { p0: alias })}
              title={t('copyAlias', { p0: alias })}
              onClick={() => copy(alias, index)}
            >
              <span className="c-facts__alias-text"><SearchHighlightedText text={alias} /></span>
              {/* A check in the alias's own width; the status below says it in words. */}
              <span className="c-facts__alias-copied" aria-hidden="true">
                <Check aria-hidden="true" />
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
