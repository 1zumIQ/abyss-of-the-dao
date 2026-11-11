'use client';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import { distinctWikiEntryKeywords } from '@daoyuan/content/wiki-dataset/presentation';
import { workshopListPathOfPackage, workshopPackagePagePath } from '@daoyuan/content/wiki-dataset/routes';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { messages as characterMessages } from '@/shared/character/messages';

import { messages } from './messages';

/** Marks content as Workshop-published, so it is never mistaken for builtin content. */
export function WorkshopSourceBadge() {
  const t = useTranslations(messages);
  return <Badge variant="secondary">{t('workshopSource')}</Badge>;
}

/** Workshop's own package page, owned by the Workshop Worker: a plain document link. */
function WorkshopPackagePageLink({
  packageId,
  className,
  openInNewTab = false,
}: {
  packageId: string;
  className?: string;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  return (
    <a href={workshopPackagePagePath(packageId)} className={className} {...newTabProps(openInNewTab)}>
      {t('openInWorkshop')}
      <ExternalLink aria-hidden="true" className="c-workshop-dataset__link-icon" />
    </a>
  );
}

/** An embed leaves its host page alone and opens Wiki or Workshop pages in a new tab. */
function newTabProps(openInNewTab: boolean) {
  return openInNewTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
}

/**
 * The favorite control of a Workshop character, stored as its
 * `workshop:<entry ID>`; Lore has no favorites.
 */
export function WorkshopFavoriteButton({ document, className }: { document: WikiEntryDocument; className?: string }) {
  const { favoriteIds, toggleFavorite } = useUserPreferences();
  if (document.kind !== 'character') return null;
  return (
    <FavoriteButton
      characterName={document.title}
      favoriteId={document.id}
      favorite={favoriteIds.has(document.id)}
      onToggleFavorite={toggleFavorite}
      className={className}
    />
  );
}

/** The kind badge a Lore entry carries beside its source badge: its category. */
export function WorkshopEntryKindBadge({ document }: { document: WikiEntryDocument }) {
  return document.kind === 'lore' ? <Badge variant="outline">{document.category}</Badge> : null;
}

/**
 * Aliases, keywords and a character's facets under the builtin character
 * labels, then its extras under their own names. Each fact appears once: an
 * empty list and an unknown facet are left out, as are keywords that repeat
 * the title or an alias, and a Lore entry's category is its badge.
 */
export function WorkshopEntryFacts({ document, className = '' }: { document: WikiEntryDocument; className?: string }) {
  const t = useTranslations(messages);
  const tCharacter = useTranslations(characterMessages);
  const keywords = distinctWikiEntryKeywords(document);
  const facts: Array<readonly [string, string]> = [
    ...(document.aliases.length > 0 ? [[t('aliases'), document.aliases.join('、')] as const] : []),
    ...(keywords.length > 0 ? [[t('keywords'), keywords.join('、')] as const] : []),
    ...(document.kind === 'character' ? [
      ...WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => {
        const value = document.facets[field];
        return value === undefined ? [] : [[tCharacter(field), value] as const];
      }),
      ...Object.entries(document.extras ?? {}),
    ] : []),
  ];
  if (facts.length === 0) return null;
  return (
    <dl className={`c-info-grid ${className}`.trim()} aria-label={t('entryProperties')}>
      {/* An extra may share a label with another fact, so a fact is keyed by its place. */}
      {facts.map(([label, value], index) => (
        <div key={`${index}:${label}`}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The entry's package, linked to its kind's list narrowed to that package,
 * its source release and Workshop's own package page.
 */
export function WorkshopProvenance({
  packageId,
  packageTitle,
  document,
  openInNewTab = false,
}: {
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const source = document.sources[0];
  const packageList = workshopListPathOfPackage(document.kind, packageId);
  return (
    <section className="c-workshop-dataset__provenance" aria-label={t('provenance')}>
      <dl className="c-info-grid">
        <div>
          <dt>{t('package')}</dt>
          <dd>
            {openInNewTab ? (
              <a href={packageList} {...newTabProps(true)}>{packageTitle}</a>
            ) : (
              <IntentPrefetchLink href={packageList as Route} prefetchMode="full">
                {packageTitle}
              </IntentPrefetchLink>
            )}
          </dd>
        </div>
        {source?.kind === 'workshop' ? (
          <div>
            <dt>{t('sourceRelease')}</dt>
            <dd>{source.version}</dd>
          </div>
        ) : null}
      </dl>
      <WorkshopPackagePageLink
        packageId={packageId}
        className="c-workshop-dataset__workshop-link"
        openInNewTab={openInNewTab}
      />
    </section>
  );
}
