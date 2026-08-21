'use client';

import {
  type ReactNode,
  type Ref,
  type UIEvent,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import {
  characterPortraitAssetsFor,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type CharacterRecord,
  type PortraitAsset,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import { getShareMessageDisplayText, type ShareLandingPayload } from '@/modules/catalog/sharing/domain';
import { FavoriteButton } from '@/modules/catalog/preferences/ui/FavoriteButton';
import {
  CharacterGenderSymbol,
  InfoGrid,
  TextAvatar,
} from '@/modules/catalog/character/ui';
import { MarkdownSection, type MarkdownTermLink } from '@/modules/catalog/terms/ui';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton, SharedFragmentHighlight } from '@/modules/catalog/sharing/ui';
import { buildCharacterTermLinks } from '@daoyuan/catalog/terms/domain';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';
import type { ModalOpeningImage } from '@/modules/catalog/modal/client';
import { CrossfadingPortraitImage } from './CrossfadingPortraitImage';
import { ModalPortraitControls } from './ModalPortraitControls';

const EMPTY_LINKABLE_CHARACTERS: readonly Pick<CharacterRecord, 'name' | 'aliases'>[] = [];

export interface CharacterDetailContentProps {
  character: CharacterRecord;
  version: VersionKey;
  linkableCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  navigationCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  favorite: boolean;
  onToggleFavorite?: (name: string) => void;
  onVersionChange?: (version: VersionKey, characterName: string) => void;
  availableVersions?: readonly VersionKey[];
  onNavigate?: (name: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchCharacter?: (name: string) => void;
  onIntentPrefetchLoreLink?: (link: MarkdownTermLink, term: string) => void;
  loreLinks?: readonly MarkdownTermLink[];
  shareLanding?: ShareLandingPayload;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  className?: string;
  showDesktopActions?: boolean;
  showVersionSelect?: boolean;
  linkCharacters?: boolean;
  openingImage?: ModalOpeningImage;
  imagePreviewButtonRef?: Ref<HTMLButtonElement>;
  onOpenImagePreview?: (portrait: PortraitAsset) => void;
  contentRef?: Ref<HTMLDivElement>;
  contentClassName?: string;
  onContentScroll?: (event: UIEvent<HTMLDivElement>) => void;
  summaryRef?: Ref<HTMLDivElement>;
  mobileActionMenu?: ReactNode;
  mediaAction?: ReactNode;
  isMobileViewport?: boolean;
  includeNaiPortraits?: boolean;
  activePortraitVariant?: PortraitVariant;
  sharePortraitVariant?: PortraitVariant;
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  activePortraitIndex?: number;
  onPortraitIndexChange?: (index: number) => void;
  onActivePortraitChange?: (portrait: PortraitAsset) => void;
}

const noopToggleFavorite: NonNullable<CharacterDetailContentProps['onToggleFavorite']> = () => {};
const noopVersionChange: NonNullable<CharacterDetailContentProps['onVersionChange']> = () => {};
const noopNavigate: NonNullable<CharacterDetailContentProps['onNavigate']> = () => {};

type CharacterPortraitMediaProps = Pick<
  CharacterDetailContentProps,
  | 'activePortraitIndex'
  | 'activePortraitVariant'
  | 'character'
  | 'imagePreviewButtonRef'
  | 'includeNaiPortraits'
  | 'isMobileViewport'
  | 'mediaAction'
  | 'onActivePortraitChange'
  | 'onOpenImagePreview'
  | 'onPortraitIndexChange'
  | 'onPortraitVariantChange'
  | 'openingImage'
  | 'version'
> & {
  alternatePortraitVariants: readonly ('female' | 'special')[];
  initialPortraitVariant?: PortraitVariant;
};

function CharacterPortraitMedia({
  activePortraitIndex,
  activePortraitVariant,
  alternatePortraitVariants,
  character,
  imagePreviewButtonRef,
  includeNaiPortraits = true,
  initialPortraitVariant,
  isMobileViewport = false,
  mediaAction,
  onActivePortraitChange,
  onOpenImagePreview,
  onPortraitIndexChange,
  onPortraitVariantChange,
  openingImage,
  version,
}: CharacterPortraitMediaProps) {
  const effectivePortraitVariant = activePortraitVariant ?? initialPortraitVariant ?? 'male';
  const portraitSelectionKey = `${version}:${character.id}:${effectivePortraitVariant}`;
  const [portraitSelection, setPortraitSelection] = useState(() => ({
    key: portraitSelectionKey,
    index: 0,
  }));
  if (portraitSelection.key !== portraitSelectionKey) {
    setPortraitSelection({ key: portraitSelectionKey, index: 0 });
  }
  const effectivePortraitIndex = activePortraitIndex ?? (
    portraitSelection.key === portraitSelectionKey ? portraitSelection.index : 0
  );
  const portrait = characterPrimaryPortraitFor(
    character,
    effectivePortraitVariant,
    effectivePortraitIndex,
    { includeNai: includeNaiPortraits },
  );
  useLayoutEffect(() => {
    if (portrait) onActivePortraitChange?.(portrait);
  }, [onActivePortraitChange, portrait]);
  const [failedPortraitUrl, setFailedPortraitUrl] = useState<string>();
  const portraitFailed = portrait?.url === failedPortraitUrl;
  const portraitGroups = useMemo(() => ({
    male: characterPortraitAssetsFor(character, 'male', { includeNai: includeNaiPortraits }),
    female: characterPortraitAssetsFor(character, 'female'),
    special: characterPortraitAssetsFor(character, 'special'),
  }), [character, includeNaiPortraits]);
  const portraitAssets = portraitGroups[effectivePortraitVariant];
  const warmPortraitSources = useMemo(() => {
    const candidates: PortraitAsset[] = [];
    const addCandidate = (candidate: (typeof portraitAssets)[number] | undefined) => {
      if (
        candidate
        && candidate.url !== portrait?.url
        && !candidates.some((existing) => existing.url === candidate.url)
      ) {
        candidates.push(candidate);
      }
    };
    const sameVariantCandidates = portraitAssets
      .map((candidate, index) => ({ candidate, distance: Math.abs(index - effectivePortraitIndex) }))
      .filter(({ candidate }) => candidate.url !== portrait?.url)
      .sort((left, right) => left.distance - right.distance);
    for (const { candidate } of sameVariantCandidates.slice(0, 2)) addCandidate(candidate);

    if (effectivePortraitVariant !== 'male') addCandidate(portraitGroups.male[0]);
    for (const alternateVariant of alternatePortraitVariants) {
      if (alternateVariant !== effectivePortraitVariant) {
        addCandidate(portraitGroups[alternateVariant][0]);
      }
    }
    return candidates.slice(0, 3);
  }, [
    alternatePortraitVariants,
    effectivePortraitIndex,
    effectivePortraitVariant,
    portrait?.url,
    portraitAssets,
    portraitGroups,
  ]);
  const changePortraitIndex = useCallback((index: number) => {
    const selectedPortrait = portraitGroups[effectivePortraitVariant][index];
    if (!selectedPortrait) return;
    onPortraitIndexChange?.(index);
    if (activePortraitIndex === undefined) {
      setPortraitSelection({ key: portraitSelectionKey, index });
    }
  }, [
    activePortraitIndex,
    effectivePortraitVariant,
    onPortraitIndexChange,
    portraitGroups,
    portraitSelectionKey,
  ]);
  const showPortraitControls = alternatePortraitVariants.length > 0 || portraitAssets.length > 1;
  const modalImage = (
    <CrossfadingPortraitImage
      key={`portrait:${version}:${character.id}`}
      source={portrait}
      warmSources={warmPortraitSources}
      handoff={openingImage?.handoff}
      alt={character.name}
      className="c-character-modal__media-image"
      fallback={(
        <TextAvatar
          alt={character.name}
          text={character.name.slice(0, 2)}
          className="c-character-modal__media-image c-text-avatar--large"
        />
      )}
      onError={() => {
        if (portrait) setFailedPortraitUrl(portrait.url);
      }}
    />
  );

  return (
    <div
      className="c-character-modal__media"
      data-testid="modal-resolved-portrait"
    >
      {portrait && onOpenImagePreview ? (
        <button
          ref={imagePreviewButtonRef}
          type="button"
          className="c-character-modal__media-preview-trigger"
          aria-label={`预览 ${character.name} 大图`}
          disabled={portraitFailed}
          onClick={() => onOpenImagePreview(portrait)}
        >
          {modalImage}
        </button>
      ) : (
        modalImage
      )}
      {showPortraitControls ? (
        <ModalPortraitControls
          key={`controls:${version}:${character.id}`}
          portraitGroups={portraitGroups}
          activeIndex={effectivePortraitIndex}
          activeVariant={effectivePortraitVariant}
          alternateVariants={alternatePortraitVariants}
          isMobileViewport={isMobileViewport}
          onIndexChange={changePortraitIndex}
          onVariantChange={onPortraitVariantChange}
        />
      ) : null}
      {mediaAction}
    </div>
  );
}

export function CharacterDetailContent({
  character,
  version,
  linkableCharacters,
  navigationCharacters,
  favorite,
  onToggleFavorite = noopToggleFavorite,
  onVersionChange = noopVersionChange,
  availableVersions,
  onNavigate = noopNavigate,
  onNavigateLoreLink,
  onIntentPrefetchCharacter,
  onIntentPrefetchLoreLink,
  loreLinks,
  shareLanding,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedMessageDismissSignal,
  className,
  showDesktopActions = true,
  showVersionSelect = true,
  linkCharacters = true,
  openingImage,
  imagePreviewButtonRef,
  onOpenImagePreview,
  contentRef,
  contentClassName,
  onContentScroll,
  summaryRef,
  mobileActionMenu,
  mediaAction,
  isMobileViewport = false,
  includeNaiPortraits = true,
  activePortraitVariant,
  sharePortraitVariant,
  onPortraitVariantChange,
  activePortraitIndex,
  onPortraitIndexChange,
  onActivePortraitChange,
}: CharacterDetailContentProps) {
  const effectiveLinkableCharacters = linkableCharacters ?? navigationCharacters ?? EMPTY_LINKABLE_CHARACTERS;
  const allMatchableNames = useMemo(() => {
    const names: string[] = [];
    for (const item of effectiveLinkableCharacters) {
      names.push(item.name);
      for (const alias of item.aliases) {
        if (alias) names.push(alias);
      }
    }
    return names;
  }, [effectiveLinkableCharacters]);
  const characterMarkdownLinks = useMemo(
    () => buildCharacterTermLinks(version, effectiveLinkableCharacters),
    [effectiveLinkableCharacters, version],
  );
  const navigateCharacterMarkdownLink = useCallback((link: MarkdownTermLink, term: string) => {
    const targetName = link.target?.kind === 'character' ? link.target.name : term;
    onNavigate(targetName);
  }, [onNavigate]);
  const prefetchCharacterMarkdownLink = useCallback((link: MarkdownTermLink, term: string) => {
    const targetName = link.target?.kind === 'character' ? link.target.name : term;
    onIntentPrefetchCharacter?.(targetName);
  }, [onIntentPrefetchCharacter]);

  const currentExcludeNames = useMemo(
    () => new Set([character.name, ...character.aliases.filter(Boolean)]),
    [character],
  );
  const activeShareLanding = shareLanding?.name === character.name && shareLanding.version === version
    ? shareLanding
    : undefined;
  const showFemalePortraitToggle = hasFemalePortraitVariant(character);
  const alternatePortraitVariants = [
    ...(showFemalePortraitToggle ? ['female' as const] : []),
    ...(hasSpecialPortraitVariant(character) ? ['special' as const] : []),
  ];
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;

  return (
    <div className={['c-character-detail-content', className].filter(Boolean).join(' ')}>
      {showDesktopActions ? (
        <div className="c-character-detail-content__actions">
          <ShareButton characterName={character.name} version={version} portrait={sharePortraitVariant} />
          <FavoriteButton
            characterName={character.name}
            favorite={favorite}
            onToggleFavorite={onToggleFavorite}
            className="c-character-modal__control-btn"
          />
        </div>
      ) : null}

      <CharacterPortraitMedia
        activePortraitIndex={activePortraitIndex}
        activePortraitVariant={activePortraitVariant}
        alternatePortraitVariants={alternatePortraitVariants}
        character={character}
        imagePreviewButtonRef={imagePreviewButtonRef}
        includeNaiPortraits={includeNaiPortraits}
        initialPortraitVariant={activeShareLanding?.portrait}
        isMobileViewport={isMobileViewport}
        mediaAction={mediaAction}
        onActivePortraitChange={onActivePortraitChange}
        onOpenImagePreview={onOpenImagePreview}
        onPortraitIndexChange={onPortraitIndexChange}
        onPortraitVariantChange={onPortraitVariantChange}
        openingImage={openingImage}
        version={version}
      />

      <div
        ref={contentRef}
        className={['c-character-modal__content', 'c-scroll-region', contentClassName]
          .filter(Boolean)
          .join(' ')}
        onScroll={onContentScroll}
      >
        <div ref={summaryRef} className="c-character-modal__summary">
          <div className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row">
                <h2><SearchHighlightedText text={character.name} /></h2>
                <CharacterGenderSymbol
                  gender={character.gender}
                  supportsFemalePortrait={showFemalePortraitToggle}
                />
                {showVersionSelect ? (
                  <ModalVersionSelect
                    version={version}
                    availableVersions={availableVersions}
                    onVersionChange={(nextVersion) => onVersionChange(nextVersion, character.name)}
                  />
                ) : (
                  <span className="c-character-modal__version-tag c-character-modal__version-tag--static">
                    {VERSION_LABELS[version]}
                  </span>
                )}
              </div>
            </div>
            {mobileActionMenu}
          </div>
          <InfoGrid character={character} />
        </div>
        <MarkdownSection
          value={character.rawText}
          characterNames={allMatchableNames}
          excludeNames={currentExcludeNames}
          onNavigate={onNavigate}
          onNavigateCharacterLink={navigateCharacterMarkdownLink}
          onNavigateLoreLink={onNavigateLoreLink}
          onIntentPrefetchCharacter={onIntentPrefetchCharacter}
          onIntentPrefetchCharacterLink={onIntentPrefetchCharacter ? prefetchCharacterMarkdownLink : undefined}
          onIntentPrefetchLoreLink={onIntentPrefetchLoreLink}
          linkCharacters={linkCharacters}
          characterLinks={characterMarkdownLinks}
          loreLinks={loreLinks}
          onFragmentSelectionChange={onFragmentSelectionChange}
          isFragmentShareOpen={isFragmentShareOpen}
          sharedMessageDismissSignal={sharedMessageDismissSignal}
          sharedFragment={sharedFragment}
          sharedMessage={sharedMessage}
          SharedFragmentHighlightComponent={SharedFragmentHighlight}
        />
      </div>
    </div>
  );
}
