'use client';

/* eslint-disable @next/next/no-img-element -- Interactive modal images use native load, selection, and data-provided URLs. */
import { type CSSProperties, type ReactNode, type Ref, type SyntheticEvent, type UIEvent, useCallback, useMemo } from 'react';
import {
  characterPortraitAssetFor,
  hasFemalePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import { getShareMessageDisplayText, type ShareLandingPayload } from '@/modules/catalog/sharing/domain';
import { FavoriteButton } from '@/modules/catalog/preferences/ui/FavoriteButton';
import {
  CharacterGenderSymbol,
  InfoGrid,
  PortraitVariantToggle,
} from '@/modules/catalog/character/ui';
import { MarkdownSection, type MarkdownTermLink } from '@/modules/catalog/terms/ui';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton, SharedFragmentHighlight } from '@/modules/catalog/sharing/ui';
import { buildCharacterTermLinks } from '@daoyuan/catalog/terms/domain';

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
  mediaStyle?: CSSProperties;
  imageFailed?: boolean;
  imageRef?: Ref<HTMLImageElement>;
  imagePreviewButtonRef?: Ref<HTMLButtonElement>;
  onImageLoad?: (event: SyntheticEvent<HTMLImageElement>) => void;
  onImageError?: () => void;
  onOpenImagePreview?: () => void;
  contentRef?: Ref<HTMLDivElement>;
  contentClassName?: string;
  onContentScroll?: (event: UIEvent<HTMLDivElement>) => void;
  summaryRef?: Ref<HTMLDivElement>;
  mobileActionMenu?: ReactNode;
  mediaAction?: ReactNode;
  isLargeImageLoaded?: boolean;
  activePortraitVariant?: PortraitVariant;
  sharePortraitVariant?: PortraitVariant;
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  portraitFallbackLayer?: {
    image: string;
    blurImage?: string;
    isReleasing: boolean;
  } | null;
}

const noopToggleFavorite: NonNullable<CharacterDetailContentProps['onToggleFavorite']> = () => {};
const noopVersionChange: NonNullable<CharacterDetailContentProps['onVersionChange']> = () => {};
const noopNavigate: NonNullable<CharacterDetailContentProps['onNavigate']> = () => {};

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
  mediaStyle,
  imageFailed = false,
  imageRef,
  imagePreviewButtonRef,
  onImageLoad,
  onImageError,
  onOpenImagePreview,
  contentRef,
  contentClassName,
  onContentScroll,
  summaryRef,
  mobileActionMenu,
  mediaAction,
  isLargeImageLoaded = true,
  activePortraitVariant,
  sharePortraitVariant,
  onPortraitVariantChange,
  portraitFallbackLayer,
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
  const effectivePortraitVariant = activePortraitVariant ?? activeShareLanding?.portrait ?? 'male';
  const portraitAsset = characterPortraitAssetFor(character, effectivePortraitVariant);
  const showPortraitToggle = hasFemalePortraitVariant(character);
  const charImage = portraitAsset.image;
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;
  const modalImage = charImage && !imageFailed ? (
    <>
      <div
        className="c-character-modal__media-blur-bg"
        style={{ backgroundImage: `url(${portraitAsset.imageThumb || charImage})` }}
      />
      {portraitAsset.imageThumb ? (
        <img
          src={portraitAsset.imageThumb}
          alt=""
          className={`c-character-modal__media-image--thumb ${isLargeImageLoaded ? 'is-hidden' : ''}`}
          aria-hidden="true"
        />
      ) : null}
      <img
        ref={imageRef}
        src={charImage}
        alt={character.name}
        className={`c-character-modal__media-image--large ${isLargeImageLoaded ? 'is-loaded' : ''}`}
        onLoad={onImageLoad}
        onError={onImageError}
      />
    </>
  ) : null;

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

      <div className="c-character-modal__media" style={mediaStyle}>
        {portraitFallbackLayer ? (
          <div
            className={`c-character-modal__portrait-fallback${portraitFallbackLayer.isReleasing ? ' is-releasing' : ''}`}
            aria-hidden="true"
          >
            {portraitFallbackLayer.blurImage ? (
              <div
                className="c-character-modal__portrait-fallback-blur"
                style={{ backgroundImage: `url(${portraitFallbackLayer.blurImage})` }}
              />
            ) : null}
            <img
              src={portraitFallbackLayer.image}
              alt=""
              className="c-character-modal__portrait-fallback-image"
            />
          </div>
        ) : null}
        {modalImage ? (
          onOpenImagePreview ? (
            <button
              ref={imagePreviewButtonRef}
              type="button"
              className="c-character-modal__media-preview-trigger"
              aria-label={`预览 ${character.name} 大图`}
              onClick={onOpenImagePreview}
            >
              {modalImage}
            </button>
          ) : (
            modalImage
          )
        ) : (
          <div className="c-text-avatar c-text-avatar--large">{character.name.slice(0, 2)}</div>
        )}
        {showPortraitToggle ? (
          <PortraitVariantToggle
            activeVariant={effectivePortraitVariant}
            onChange={onPortraitVariantChange}
            className="c-character-modal__portrait-switch"
          />
        ) : null}
        {mediaAction}
      </div>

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
                <h2>{character.name}</h2>
                <CharacterGenderSymbol
                  gender={character.gender}
                  supportsFemalePortrait={showPortraitToggle}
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
