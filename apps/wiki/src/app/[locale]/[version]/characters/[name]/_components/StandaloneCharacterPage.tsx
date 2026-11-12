'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from 'react';
import type { Route } from 'next';
import { Badge } from '@daoyuan/ui/badge';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { isWorkshopEntryPath, workshopRouteKindOfPath } from '@daoyuan/content/wiki-dataset/routes';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';
import {
  isCurrentDocumentLocation,
  regionAnchorClickTarget,
  useRegionNavigation,
} from '@/shared/shell/region-navigation';
import { ReaderPendingSkeleton, RegionPendingOverlay } from '@/shared/shell/RegionPendingOverlay';

import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/content/versioning';
import type {
  CharacterNavigationEntry,
  PortraitVariant,
} from '@daoyuan/content/character/domain';
import {
  replacePortraitSearchParam,
  resolvePortraitRouteStateFromLocation,
} from '@daoyuan/content/character/routes';
import type { LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import {
  characterEntryNeighbours,
  characterEntryPortrait,
  characterEntryPortraitVariants,
  characterEntryTermLinks,
  characterEntryView,
  type CharacterEntry,
  type CharacterNeighbour,
} from '@/features/modal/character/character-entry';
import { CharacterEntryFacts } from '@/features/modal/character/CharacterEntryFacts';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { PortraitVariantToggle } from './PortraitVariantToggle';
import { TextAvatar } from '@/shared/character/TextAvatar';
import type { ListNeighbours } from '@/shared/catalog/list-neighbours';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { useWorkshopEntryRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { ShareButton } from '@daoyuan/sharing/ui';
import { useUserPreferencesContext } from '@/features/preferences/UserPreferencesProvider';
import { DEFAULT_PORTRAIT_PREFERENCES, resolvePreferredPortraitVariant } from '@/features/preferences/preferences';
import { ApplauseButton, ApplauseStatsPopover } from '@daoyuan/applause/ui';
import { useApplauseCharacterConsumer } from '@daoyuan/applause/client/provider';
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { useImageComponents } from '@daoyuan/ui/image/components';

type StandaloneCharacterPageProps = {
  entry: CharacterEntry;
  /** A builtin character's version: its characters in order, which the body links and the page steps through, and its Lore. */
  navigationCharacters?: readonly CharacterNavigationEntry[];
  loreEntriesForLinks?: readonly LoreTermLinkSource[];
  /** A Workshop character's neighbours in the Workshop character index, which the page steps to. */
  workshopNeighbours?: ListNeighbours<CharacterNeighbour>;
};

const EMPTY_LORE_ENTRIES: readonly LoreTermLinkSource[] = [];
const EMPTY_NAVIGATION_CHARACTERS: readonly CharacterNavigationEntry[] = [];
const NO_NEIGHBOURS: ListNeighbours<CharacterNeighbour> = { previous: null, next: null };
const NO_CHARACTER_NAMES: string[] = [];

/** A builtin or Workshop character detail page. */
function isCharacterDetailPath(pathname: string): boolean {
  if (isWorkshopEntryPath(pathname)) return workshopRouteKindOfPath(pathname) === 'character';
  const [version, section, name, ...rest] = pathname.split('/').filter(Boolean);
  return section === 'characters'
    && name !== undefined
    && rest.length === 0
    && version !== undefined
    && normalizeVersionKey(version) !== undefined;
}

export function StandaloneCharacterPage(props: StandaloneCharacterPageProps) {
  return (
    <ApplauseCoreBoundary enabled={props.entry.kind === 'builtin'}>
      {props.entry.kind === 'workshop'
        ? <WorkshopCharacterPage {...props} workshop={props.entry.workshop} />
        : <StandaloneCharacterPageContent {...props} />}
    </ApplauseCoreBoundary>
  );
}

/** The page over the release of a Workshop character that its release switch shows. */
function WorkshopCharacterPage({
  workshop,
  ...props
}: StandaloneCharacterPageProps & { workshop: WorkshopEntryView<'character'> }) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  const entry = useMemo<CharacterEntry>(() => ({ kind: 'workshop', workshop: view }), [view]);
  return <StandaloneCharacterPageContent {...props} entry={entry} workshopRelease={release} />;
}

function StandaloneCharacterPageContent({
  entry,
  navigationCharacters = EMPTY_NAVIGATION_CHARACTERS,
  loreEntriesForLinks = EMPTY_LORE_ENTRIES,
  workshopNeighbours = NO_NEIGHBOURS,
  workshopRelease,
}: StandaloneCharacterPageProps & {
  /** The release switch of a Workshop character, which stands for its source badge. */
  workshopRelease?: WorkshopReleaseChoice | null;
}) {
  const { ProgressiveImage } = useImageComponents();
  const t = useTranslations(messages);
  const tWorkshop = useTranslations(workshopMessages);
  const view = useMemo(() => characterEntryView(entry), [entry]);
  // A game version's character: applause, share links and portrait variants follow it.
  const character = entry.kind === 'builtin' ? entry.character : undefined;
  const version = entry.kind === 'builtin' ? entry.version : null;
  useApplauseCharacterConsumer(character?.id ?? 0, character !== undefined);
  const userPreferences = useUserPreferencesContext();
  const portraitPreferences = userPreferences?.portraitPreferences ?? DEFAULT_PORTRAIT_PREFERENCES;
  const portraitVariants = characterEntryPortraitVariants(entry);
  const preferredPortraitVariant = resolvePreferredPortraitVariant(portraitPreferences, portraitVariants);
  const isPortraitHydrated = userPreferences?.isPortraitHydrated ?? true;
  const supportsPortraitToggle = portraitVariants.female;
  const supportsSpecialPortrait = portraitVariants.special;
  const hasAlternatePortrait = supportsPortraitToggle || supportsSpecialPortrait;
  const [isPortraitReady, setIsPortraitReady] = useState(!hasAlternatePortrait);
  const [activePortraitVariant, setActivePortraitVariant] = useState<PortraitVariant>('male');
  const [sharePortraitVariant, setSharePortraitVariant] = useState<PortraitVariant | undefined>();
  const activePortrait = characterEntryPortrait(entry, activePortraitVariant);
  const portrait = isPortraitReady ? activePortrait : undefined;
  const termLinks = useMemo(
    () => characterEntryTermLinks(entry, { characters: navigationCharacters, lore: loreEntriesForLinks }),
    [entry, loreEntriesForLinks, navigationCharacters],
  );
  const excludedNames = useMemo(
    () => new Set([view.name, ...view.aliases.filter(Boolean)]),
    [view.aliases, view.name],
  );
  const identityLabel = view.tagline || t('unknownIdentity');

  const imageAspect = activePortrait
    ? activePortrait.width / activePortrait.height
    : 2 / 3;

  const mediaStyle = {
    '--character-image-aspect': imageAspect.toString(),
  } as CSSProperties;

  useEffect(() => {
    if (!character) return undefined;
    let cancelled = false;
    const state = resolvePortraitRouteStateFromLocation({
      character,
      fallbackPortrait: preferredPortraitVariant,
      fallbackShouldShare: preferredPortraitVariant !== 'male',
      isPortraitHydrated,
      waitForPreferenceHydration: true,
    });
    if (state.needsPortraitPreferenceHydration) {
      queueMicrotask(() => {
        if (!cancelled) setIsPortraitReady(false);
      });
      return () => {
        cancelled = true;
      };
    }
    if (state.normalizedUrlPortrait !== state.currentUrlPortrait) {
      replacePortraitSearchParam(state.normalizedUrlPortrait);
    }
    queueMicrotask(() => {
      if (cancelled) return;
      setActivePortraitVariant(state.activeVariant);
      setSharePortraitVariant(state.explicitVariant);
      setIsPortraitReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [character, isPortraitHydrated, preferredPortraitVariant]);

  const handlePortraitVariantChange = (variant: PortraitVariant) => {
    setActivePortraitVariant(variant);
    setSharePortraitVariant(variant);
    setIsPortraitReady(true);
    replacePortraitSearchParam(variant);
  };

  const { previous: prevChar, next: nextChar } = characterEntryNeighbours(entry, navigationCharacters, workshopNeighbours);
  const { pending: isNavigating, push: pushCharacterHref } = useRegionNavigation();
  // Another character's page replaces this one in place: both panels show
  // their pending state over their current box until it commits.
  const followCharacterAnchorClick = (event: MouseEvent<HTMLElement>) => {
    const target = regionAnchorClickTarget(event);
    if (!target || !isCharacterDetailPath(target.url.pathname) || isCurrentDocumentLocation(target.url)) return;
    event.preventDefault();
    pushCharacterHref(`${target.url.pathname}${target.url.search}${target.url.hash}`);
  };

  return (
    <main
      className="l-app-shell c-character-detail"
      aria-label={t('characterDetailPage', { p0: view.name })}
      onClickCapture={followCharacterAnchorClick}
    >
      <div className="c-character-detail__stage">
        <article className="c-character-detail__shell" aria-busy={isNavigating || undefined}>
          <aside className="c-character-detail__portrait-panel" aria-label={t('characterPortrait', { p0: view.name })}>
            {isNavigating ? (
              <RegionPendingOverlay variant="fill">
                <LoadingSkeleton />
              </RegionPendingOverlay>
            ) : null}
            <div className="c-character-detail__portrait-frame" style={mediaStyle}>
              {isPortraitReady ? (
                <>
                  {portrait?.blurDataURL ? (
                    <div
                      className="c-character-detail__portrait-glow"
                      style={{ backgroundImage: `url(${portrait.blurDataURL})` }}
                    />
                  ) : null}
                  <ProgressiveImage
                    key={portrait?.url ?? `missing:${view.stateKey}`}
                    source={portrait}
                    alt={view.name}
                    fallback={(
                      <TextAvatar alt={view.name} text={view.name.slice(0, 2)} />
                    )}
                  />
                </>
              ) : (
                <div className="c-character-detail__portrait-placeholder" aria-hidden="true" />
              )}
              {supportsPortraitToggle ? (
                <PortraitVariantToggle
                  activeVariant={activePortraitVariant}
                  onChange={handlePortraitVariantChange}
                  className="c-character-detail__portrait-switch"
                />
              ) : null}
              {supportsSpecialPortrait ? (
                <PortraitVariantToggle
                  activeVariant={activePortraitVariant}
                  alternateVariant="special"
                  onChange={handlePortraitVariantChange}
                  className="c-character-detail__portrait-switch c-character-detail__portrait-switch--special"
                />
              ) : null}
            </div>
          </aside>

          <section className="c-character-detail__reader-panel" aria-labelledby="character-detail-title">
            {isNavigating ? (
              <RegionPendingOverlay>
                <ReaderPendingSkeleton badgesFirst />
              </RegionPendingOverlay>
            ) : null}
            <div className="c-character-detail__hero">
              <div className="c-character-detail__title-stack">
                <div className="c-character-detail__meta-badges" aria-label={t('characterProperties')}>
                  {workshopRelease ? (
                    <WorkshopReleaseSelect
                      release={workshopRelease}
                      className="c-character-modal__version-tag"
                      staticClassName="c-character-modal__version-tag--static"
                    />
                  ) : (
                    <Badge variant="secondary">{version === null ? tWorkshop('workshopSource') : VERSION_LABELS[version]}</Badge>
                  )}
                  <Badge variant="outline">{view.world || t('unknownWorld')}</Badge>
                </div>
                <div className="c-character-detail__title-row">
                  <h1 id="character-detail-title">{view.name}</h1>
                  <CharacterGenderSymbol
                    gender={view.gender}
                    supportsFemalePortrait={supportsPortraitToggle}
                  />
                </div>
                <p>{identityLabel}</p>
              </div>

              {character && version !== null ? (
                <div className="c-character-detail__hero-actions">
                  <ApplauseStatsPopover
                    character={character}
                    className="c-character-detail__stats-trigger"
                  />
                  <ApplauseButton character={character} />
                  <ShareButton
                    characterName={character.name}
                    version={version}
                    portrait={sharePortraitVariant}
                    triggerClassName="c-icon-button c-character-detail__share-trigger"
                  />
                </div>
              ) : null}
              {entry.kind === 'workshop' ? (
                <div className="c-character-detail__hero-actions">
                  <WorkshopInfoButton entry={entry.workshop} className="c-character-detail__share-trigger" />
                </div>
              ) : null}
            </div>

            <CharacterEntryFacts entry={entry} />
            <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
              <div className="c-character-detail__separator-line" />
              <span className="c-character-detail__separator-icon">✦</span>
              <div className="c-character-detail__separator-line" />
            </div>
            <MarkdownSection
              value={view.body}
              characterNames={NO_CHARACTER_NAMES}
              excludeNames={excludedNames}
              characterLinks={termLinks.characters}
              loreLinks={termLinks.lore}
              termLinkNavigation="document"
              navigateTermHref={pushCharacterHref}
            />

            {(prevChar || nextChar) && (
              <div className="c-character-detail__bottom-nav" role="navigation" aria-label={t('characterNavigation')}>
                {prevChar ? (
                  <IntentPrefetchLink
                    href={prevChar.path as Route}
                    prefetchMode="full"
                    className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
                  >
                    <span className="c-character-detail__bottom-nav-label">{t('previousCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{prevChar.name}</span>
                  </IntentPrefetchLink>
                ) : (
                  <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
                    <span className="c-character-detail__bottom-nav-label">{t('previousCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{t('none')}</span>
                  </div>
                )}
                {nextChar ? (
                  <IntentPrefetchLink
                    href={nextChar.path as Route}
                    prefetchMode="full"
                    className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
                  >
                    <span className="c-character-detail__bottom-nav-label">{t('nextCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{nextChar.name}</span>
                  </IntentPrefetchLink>
                ) : (
                  <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
                    <span className="c-character-detail__bottom-nav-label">{t('nextCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{t('none')}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        </article>
      </div>
    </main>
  );
}
