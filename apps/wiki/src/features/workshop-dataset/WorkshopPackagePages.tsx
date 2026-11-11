'use client';

import type { MouseEvent, ReactNode } from 'react';
import type { Route } from 'next';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { IntentLink, IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import {
  workshopEntryPath,
  workshopPackageLoreCategoryPath,
  workshopPackageLorePath,
  workshopPackagePath,
} from '@daoyuan/content/wiki-dataset/routes';
import { LorePageSeparator } from '@/features/lore/LorePageSeparator';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { decodedImageHandoffFrom } from '@/shared/character/portrait';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';

import { messages } from './messages';
import type {
  WorkshopCharacterCard,
  WorkshopLoreCategoryView,
  WorkshopLoreListEntry,
  WorkshopPackageView,
} from './projection';
import { WorkshopPackagePageLink, WorkshopSourceBadge } from './WorkshopEntryParts';

const CARD_PORTRAIT_SIZES = [
  '(max-width: 24.25rem) calc(100vw - 1.25rem)',
  '(max-width: 36.625rem) calc((100vw - 2.25rem) / 2)',
  '(max-width: 50.5rem) calc((100vw - 3.25rem) / 3)',
  '11.5rem',
].join(', ');

function WorkshopListShell({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <main className="l-app-shell c-character-detail c-lore-page" aria-labelledby={labelledBy}>
      <div className="c-character-detail__stage">{children}</div>
    </main>
  );
}

function WorkshopListHero({
  id,
  heading,
  introduction,
  view,
  count,
}: {
  id: string;
  heading: string;
  introduction: string;
  view: WorkshopPackageView;
  count: string;
}) {
  const t = useTranslations(messages);
  return (
    <div className="c-character-detail__hero">
      <div className="c-character-detail__title-stack">
        <div className="c-character-detail__title-row">
          <h1 id={id}>{heading}</h1>
        </div>
        <p className="c-lore-page__intro">{introduction}</p>
        <p className="c-workshop-dataset__source">
          <span>{t('workshopPackage')}</span>
          <WorkshopPackagePageLink packageId={view.packageId} className="c-workshop-dataset__workshop-link" />
        </p>
      </div>
      <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('packageProperties')}>
        <WorkshopSourceBadge />
        <Badge variant="outline">{count}</Badge>
      </div>
    </div>
  );
}

/** Links between a package's character gallery and its Lore list, shown only when the other side has entries. */
function WorkshopSiblingLink({ href, label }: { href: string; label: string }) {
  return (
    <p className="c-workshop-dataset__sibling">
      <IntentPrefetchLink href={href as Route} prefetchMode="full">{label}</IntentPrefetchLink>
    </p>
  );
}

function WorkshopCharacterCardView({ card, galleryPath }: { card: WorkshopCharacterCard; galleryPath: Route }) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  const { openRouteModal, prefetchRouteModal } = useRouteModalCoordinator();
  const targetRoute = resolveRootSlotModalRoute(workshopEntryPath('character', card.id));
  const displayHref = targetRoute.displayPath ?? targetRoute.href;
  const portrait = card.portrait ?? undefined;

  return (
    <article className="c-character-card">
      <IntentLink
        href={displayHref}
        prefetch={false}
        onIntent={() => prefetchRouteModal(targetRoute)}
        className="c-character-card__open-btn"
        aria-label={t('viewCharacterDetails', { p0: card.title })}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const handoff = decodedImageHandoffFrom(portrait?.url, event.currentTarget.querySelector('img'));
          openRouteModal({
            source: 'gallery',
            targetRoute,
            backgroundPath: galleryPath,
            context: {
              variant: 'gallery',
              backgroundSearch: undefined,
              closeToPath: undefined,
              closeStrategy: undefined,
              characterSequenceVersion: undefined,
              characterSequenceEntries: [],
              shareLanding: undefined,
              resolveRoute: resolveRootSlotModalRoute,
            },
            openingImage: portrait ? { portrait, handoff } : undefined,
            targetName: card.title,
          });
        }}
      >
        <ThumbnailImage
          key={portrait?.url ?? `missing:${card.id}`}
          source={portrait}
          sizes={CARD_PORTRAIT_SIZES}
          coverAspectRatio={2 / 3}
          alt={card.title}
          fallback={<TextAvatar alt={card.title} text={card.title.slice(0, 2)} />}
          loading="lazy"
          decoding="async"
        />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <h2>{card.title}</h2>
            </div>
            {card.aliases.length > 0 ? (
              <span className="c-character-card__affiliation" title={card.aliases.join('、')}>
                {card.aliases.join('、')}
              </span>
            ) : null}
          </div>
          <p>{card.summary}</p>
          <div className="c-character-card__badges">
            <WorkshopSourceBadge />
          </div>
        </div>
      </IntentLink>
    </article>
  );
}

/** `/packages/<packageId>`: the package's characters. */
export function WorkshopPackageGallery({
  view,
  cards,
}: {
  view: WorkshopPackageView;
  cards: readonly WorkshopCharacterCard[];
}) {
  const t = useTranslations(messages);
  return (
    <WorkshopListShell labelledBy="workshop-package-title">
      <WorkshopListHero
        id="workshop-package-title"
        heading={view.title}
        introduction={t('packageIntroduction')}
        view={view}
        count={t('characterCount', { count: view.characterCount })}
      />
      {view.loreCount > 0 ? (
        <WorkshopSiblingLink href={workshopPackageLorePath(view.packageId)} label={t('browseLore')} />
      ) : null}
      <LorePageSeparator />
      {cards.length > 0 ? (
        <section
          className="c-character-virtual-grid c-character-virtual-grid--static"
          aria-label={t('characterList', { p0: view.title })}
        >
          <div className="l-character-grid">
            {cards.map((card) => (
              <WorkshopCharacterCardView
                key={card.id}
                card={card}
                galleryPath={workshopPackagePath(view.packageId) as Route}
              />
            ))}
          </div>
        </section>
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="workshop-package-empty-title"
          title={t('noCharacters')}
          description={t('packageIntroduction')}
        />
      )}
    </WorkshopListShell>
  );
}

function WorkshopLoreEntryList({ entries, label }: { entries: readonly WorkshopLoreListEntry[]; label: string }) {
  return (
    <div className="c-lore-entry-list" aria-label={label}>
      {entries.map((entry) => (
        <article className="c-lore-entry-card" key={entry.id}>
          <div className="c-lore-entry-card__header">
            <a href={workshopEntryPath('lore', entry.id)} className="c-lore-entry-card__title">{entry.title}</a>
          </div>
          {entry.aliases.length > 0 ? (
            <div className="c-lore-entry-card__keys">
              {entry.aliases.map((alias) => <span key={alias}>{alias}</span>)}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}

/** `/packages/<packageId>/lore`: the package's Lore categories and their entries. */
export function WorkshopLoreIndex({
  view,
  categories,
}: {
  view: WorkshopPackageView;
  categories: readonly WorkshopLoreCategoryView[];
}) {
  const t = useTranslations(messages);
  return (
    <WorkshopListShell labelledBy="workshop-lore-title">
      <WorkshopListHero
        id="workshop-lore-title"
        heading={view.title}
        introduction={t('loreIntroduction')}
        view={view}
        count={t('entryCount', { count: view.loreCount })}
      />
      {view.characterCount > 0 ? (
        <WorkshopSiblingLink href={workshopPackagePath(view.packageId)} label={t('browseCharacters')} />
      ) : null}
      <LorePageSeparator />
      {categories.length > 0 ? (
        <div className="c-lore-category-grid" aria-label={t('loreCategories')}>
          {categories.map(({ category, entries }) => (
            <article className="c-lore-category-card" key={category}>
              <IntentPrefetchLink
                href={workshopPackageLoreCategoryPath(view.packageId, category) as Route}
                prefetchMode="full"
                className="c-lore-category-card__title"
              >
                {category}
              </IntentPrefetchLink>
              <p>{t('entryCount', { count: entries.length })}</p>
              <div className="c-lore-category-card__samples" aria-label={t('categoryEntries', { p0: category })}>
                {entries.map((entry) => (
                  <a key={entry.id} href={workshopEntryPath('lore', entry.id)}>{entry.title}</a>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="workshop-lore-empty-title"
          title={t('noLore')}
          description={t('loreIntroduction')}
        />
      )}
    </WorkshopListShell>
  );
}

/** `/packages/<packageId>/lore/<category>`: one category's entries, titled from the manifest. */
export function WorkshopLoreCategoryPage({
  view,
  category,
}: {
  view: WorkshopPackageView;
  category: WorkshopLoreCategoryView;
}) {
  const t = useTranslations(messages);
  return (
    <WorkshopListShell labelledBy="workshop-lore-category-title">
      <WorkshopListHero
        id="workshop-lore-category-title"
        heading={category.category}
        introduction={t('categoryIntroduction')}
        view={view}
        count={t('entryCount', { count: category.entries.length })}
      />
      <LorePageSeparator />
      <WorkshopLoreEntryList entries={category.entries} label={t('categoryEntries', { p0: category.category })} />
    </WorkshopListShell>
  );
}
