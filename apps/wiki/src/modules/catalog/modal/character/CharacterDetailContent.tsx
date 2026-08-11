'use client';

import { type CSSProperties, type ReactNode, type Ref, type UIEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  characterPortraitAssetsFor,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type CharacterRecord,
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
import { Image, ProgressiveImage } from '@/platform/image/client';
import type { ModalOpeningImage } from '@/modules/catalog/modal/client';
import { ModalPortraitControls } from './ModalPortraitControls';

const EMPTY_LINKABLE_CHARACTERS: readonly Pick<CharacterRecord, 'name' | 'aliases'>[] = [];
/* Mirrors --modal-media-fade-motion in modal.css; timer removes the leaving layer after the fade. */
const PORTRAIT_CROSSFADE_MS = 320;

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
  openingImage?: ModalOpeningImage;
  imagePreviewButtonRef?: Ref<HTMLButtonElement>;
  onOpenImagePreview?: () => void;
  contentRef?: Ref<HTMLDivElement>;
  contentClassName?: string;
  onContentScroll?: (event: UIEvent<HTMLDivElement>) => void;
  summaryRef?: Ref<HTMLDivElement>;
  mobileActionMenu?: ReactNode;
  mediaAction?: ReactNode;
  isMobileViewport?: boolean;
  activePortraitVariant?: PortraitVariant;
  sharePortraitVariant?: PortraitVariant;
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  activePortraitIndex?: number;
  onPortraitIndexChange?: (index: number) => void;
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
  activePortraitVariant,
  sharePortraitVariant,
  onPortraitVariantChange,
  activePortraitIndex,
  onPortraitIndexChange,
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
  const effectivePortraitIndex = activePortraitIndex ?? 0;
  const portrait = characterPrimaryPortraitFor(character, effectivePortraitVariant, effectivePortraitIndex);
  const [failedPortraitUrl, setFailedPortraitUrl] = useState<string>();
  const portraitFailed = portrait?.url === failedPortraitUrl;
  // Crossfade: keep the outgoing portrait mounted briefly so it can fade out
  // above the incoming image instead of vanishing in one frame.
  const [previousPortrait, setPreviousPortrait] = useState(portrait);
  const [leavingPortrait, setLeavingPortrait] = useState<typeof portrait>();
  if (portrait?.url !== previousPortrait?.url) {
    setPreviousPortrait(portrait);
    if (previousPortrait && previousPortrait.url !== portrait?.url) {
      setLeavingPortrait(previousPortrait);
    }
  }
  useEffect(() => {
    if (!leavingPortrait) return;
    const timeout = window.setTimeout(() => setLeavingPortrait(undefined), PORTRAIT_CROSSFADE_MS);
    return () => window.clearTimeout(timeout);
  }, [leavingPortrait]);
  const showFemalePortraitToggle = hasFemalePortraitVariant(character);
  const alternatePortraitVariant: 'female' | 'special' | undefined = showFemalePortraitToggle
    ? 'female'
    : hasSpecialPortraitVariant(character) ? 'special' : undefined;
  const portraitGroups = useMemo(() => ({
    male: characterPortraitAssetsFor(character, 'male'),
    female: characterPortraitAssetsFor(character, 'female'),
    special: characterPortraitAssetsFor(character, 'special'),
  }), [character]);
  const portraitAssets = portraitGroups[effectivePortraitVariant];
  const showPortraitControls = alternatePortraitVariant !== undefined || portraitAssets.length > 1;
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;
  const modalImage = (
    <ProgressiveImage
      source={portrait}
      handoff={openingImage?.handoff}
      preserveThumbnail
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
        {portrait && onOpenImagePreview ? (
            <button
              ref={imagePreviewButtonRef}
              type="button"
              className="c-character-modal__media-preview-trigger"
              aria-label={`预览 ${character.name} 大图`}
              disabled={portraitFailed}
              onClick={onOpenImagePreview}
            >
              {modalImage}
            </button>
        ) : (
          modalImage
        )}
        {leavingPortrait ? (
          <Image
            key={leavingPortrait.url}
            src={leavingPortrait.url}
            width={leavingPortrait.width}
            height={leavingPortrait.height}
            unoptimized
            alt=""
            aria-hidden="true"
            className="c-character-modal__media-image c-character-modal__media-image--leaving"
          />
        ) : null}
        {showPortraitControls ? (
          <ModalPortraitControls
            key={`${version}:${character.id}`}
            portraitGroups={portraitGroups}
            activeIndex={effectivePortraitIndex}
            activeVariant={effectivePortraitVariant}
            alternateVariant={alternatePortraitVariant}
            isMobileViewport={isMobileViewport}
            onIndexChange={onPortraitIndexChange}
            onVariantChange={onPortraitVariantChange}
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
