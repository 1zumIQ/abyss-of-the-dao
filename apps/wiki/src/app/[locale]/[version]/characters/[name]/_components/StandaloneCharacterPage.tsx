'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Badge } from '@daoyuan/ui/badge';

import { VERSION_LABELS } from '@daoyuan/content/versioning';
import type {
  CharacterNavigationEntry,
  PortraitVariant,
} from '@daoyuan/content/character/domain';
import {
  characterPath,
  replacePortraitSearchParam,
  resolvePortraitRouteStateFromLocation,
} from '@daoyuan/content/character/routes';
import { buildLoreTermLinks, type LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import {
  characterEntryPortrait,
  characterEntryPortraitVariants,
  characterEntryView,
  type CharacterEntry,
} from '@/features/modal/character/character-entry';
import { CharacterEntryFacts } from '@/features/modal/character/CharacterEntryFacts';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { PortraitVariantToggle } from './PortraitVariantToggle';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { MarkdownSection, type MarkdownTermLink } from '@/shared/terms/MarkdownSection';
import { messages as workshopMessages } from '@/shared/workshop/messages';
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
};

const EMPTY_LORE_ENTRIES: readonly LoreTermLinkSource[] = [];
const EMPTY_NAVIGATION_CHARACTERS: readonly CharacterNavigationEntry[] = [];
const NO_TERM_LINKS: readonly MarkdownTermLink[] = [];

export function StandaloneCharacterPage(props: StandaloneCharacterPageProps) {
  return (
    <ApplauseCoreBoundary enabled={props.entry.kind === 'builtin'}>
      <StandaloneCharacterPageContent {...props} />
    </ApplauseCoreBoundary>
  );
}

function StandaloneCharacterPageContent({
  entry,
  navigationCharacters = EMPTY_NAVIGATION_CHARACTERS,
  loreEntriesForLinks = EMPTY_LORE_ENTRIES,
}: StandaloneCharacterPageProps) {
  const { ProgressiveImage } = useImageComponents();
  const t = useTranslations(messages);
  const tWorkshop = useTranslations(workshopMessages);
  const view = useMemo(() => characterEntryView(entry), [entry]);
  // A game version's character: applause, share links, portrait variants,
  // term links and the steps through the version's characters follow it.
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
  const characterNames = useMemo(
    () => navigationCharacters.flatMap((item) => [item.name, ...item.aliases.filter(Boolean)]),
    [navigationCharacters],
  );
  const characterLinks = useMemo(() => (version === null ? NO_TERM_LINKS : navigationCharacters.map((item) => ({
    terms: [item.name, ...item.aliases.filter(Boolean)],
    href: characterPath(version, item.name),
  }))), [navigationCharacters, version]);
  const loreLinks = useMemo(
    () => (version === null ? NO_TERM_LINKS : buildLoreTermLinks(version, loreEntriesForLinks)),
    [loreEntriesForLinks, version],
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

  const currentIndex = navigationCharacters.findIndex(
    (item) => item.name === view.name || item.id === character?.id
  );
  const prevChar = currentIndex > 0 ? navigationCharacters[currentIndex - 1] : null;
  const nextChar = currentIndex >= 0 && currentIndex < navigationCharacters.length - 1
    ? navigationCharacters[currentIndex + 1]
    : null;

  return (
    <main className="l-app-shell c-character-detail" aria-label={t('characterDetailPage', { p0: view.name })}>
      <div className="c-character-detail__stage">
        <article className="c-character-detail__shell">
          <aside className="c-character-detail__portrait-panel" aria-label={t('characterPortrait', { p0: view.name })}>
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
            <div className="c-character-detail__hero">
              <div className="c-character-detail__title-stack">
                <div className="c-character-detail__meta-badges" aria-label={t('characterProperties')}>
                  <Badge variant="secondary">{version === null ? tWorkshop('workshopSource') : VERSION_LABELS[version]}</Badge>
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
            </div>

            <CharacterEntryFacts entry={entry} />
            <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
              <div className="c-character-detail__separator-line" />
              <span className="c-character-detail__separator-icon">✦</span>
              <div className="c-character-detail__separator-line" />
            </div>
            <MarkdownSection
              value={view.body}
              characterNames={characterNames}
              excludeNames={excludedNames}
              characterLinks={characterLinks}
              loreLinks={loreLinks}
              termLinkNavigation="document"
            />

            {version !== null && (prevChar || nextChar) && (
              <div className="c-character-detail__bottom-nav" role="navigation" aria-label={t('characterNavigation')}>
                {prevChar ? (
                  <a
                    href={characterPath(version, prevChar.name)}
                    className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
                  >
                    <span className="c-character-detail__bottom-nav-label">{t('previousCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{prevChar.name}</span>
                  </a>
                ) : (
                  <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
                    <span className="c-character-detail__bottom-nav-label">{t('previousCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{t('none')}</span>
                  </div>
                )}
                {nextChar ? (
                  <a
                    href={characterPath(version, nextChar.name)}
                    className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
                  >
                    <span className="c-character-detail__bottom-nav-label">{t('nextCharacter')}</span>
                    <span className="c-character-detail__bottom-nav-name">{nextChar.name}</span>
                  </a>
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
