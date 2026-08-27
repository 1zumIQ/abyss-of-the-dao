'use client';

import {
  type ReactNode,
  type Ref,
  type UIEvent,
  useCallback,
  useMemo,
} from 'react';
import {
  characterPortraitAssetsFor,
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
import { ModalPortraitControls } from './ModalPortraitControls';
import {
  ModalMedia,
  type ModalMediaGroup,
  type ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';
import { ProgressiveImage } from '@/platform/image/client';
import { prefetchCharacterPortraitThumbnails } from './prefetch-character-portrait-thumbnails';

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
  mediaPreviewCloseSignal?: number;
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
  | 'includeNaiPortraits'
  | 'isMobileViewport'
  | 'mediaAction'
  | 'mediaPreviewCloseSignal'
  | 'onActivePortraitChange'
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
  includeNaiPortraits = true,
  initialPortraitVariant,
  isMobileViewport = false,
  mediaAction,
  mediaPreviewCloseSignal,
  onActivePortraitChange,
  onPortraitIndexChange,
  onPortraitVariantChange,
  openingImage,
  version,
}: CharacterPortraitMediaProps) {
  const effectivePortraitVariant = activePortraitVariant ?? initialPortraitVariant ?? 'male';
  const portraitGroups = useMemo(() => ({
    male: characterPortraitAssetsFor(character, 'male', { includeNai: includeNaiPortraits }),
    female: characterPortraitAssetsFor(character, 'female'),
    special: characterPortraitAssetsFor(character, 'special'),
  }), [character, includeNaiPortraits]);
  const groups = useMemo<ModalMediaGroup<PortraitAsset>[]>(() => [
    { id: 'male', label: '默认', images: portraitGroups.male },
    ...alternatePortraitVariants.map((variant) => ({
      id: variant,
      label: variant === 'female' ? '女版' : '特殊',
      images: portraitGroups[variant],
    })),
  ], [alternatePortraitVariants, portraitGroups]);

  const renderPortrait = useCallback((request: ModalMediaRenderRequest<PortraitAsset>) => (
    <ProgressiveImage
      key={`${request.presentation}:${request.image.url}`}
      source={request.image}
      handoff={
        request.presentation === 'main'
        && openingImage?.portrait.url === request.image.url
          ? openingImage.handoff
          : undefined
      }
      preserveThumbnail={request.presentation === 'main'}
      deferOriginal={request.deferOriginal}
      alt={request.alt}
      className={request.className}
      fallback={null}
      style={request.style}
      draggable={request.draggable}
      onPresentationReady={() => request.onPresentationReady()}
      onLoad={() => request.onLoad()}
      onError={() => request.onError()}
      onMouseDown={request.onMouseDown}
      onMouseMove={request.onMouseMove}
      onMouseUp={request.onMouseUp}
      onTouchStart={request.onTouchStart}
      onTouchMove={request.onTouchMove}
      onTouchEnd={request.onTouchEnd}
    />
  ), [openingImage]);
  const warmPortraits = useCallback((images: readonly PortraitAsset[]) => (
    prefetchCharacterPortraitThumbnails(images)
  ), []);

  return (
    <ModalMedia
      key={`${version}:${character.id}`}
      label={character.name}
      groups={groups}
      activeGroupId={activePortraitVariant}
      activeIndex={activePortraitIndex}
      defaultGroupId={effectivePortraitVariant}
      renderImage={renderPortrait}
      warmImages={warmPortraits}
      fallback={(
        <TextAvatar
          alt={character.name}
          text={character.name.slice(0, 2)}
          className="c-character-modal__media-image c-text-avatar--large"
        />
      )}
      className="c-character-modal__media"
      imageClassName="c-character-modal__media-image"
      action={mediaAction}
      previewCloseSignal={mediaPreviewCloseSignal}
      onActiveImageChange={onActivePortraitChange}
      onSelectionChange={({ groupId, index }) => {
        const variant = groupId as PortraitVariant;
        if (variant !== effectivePortraitVariant) {
          onPortraitVariantChange?.(variant);
        }
        onPortraitIndexChange?.(index);
      }}
      renderControls={({ activeGroupId: groupId, activeIndex: index, select, selectIndex }) => {
        const variant = groupId as PortraitVariant;
        const portraitAssets = portraitGroups[variant];
        const showControls = alternatePortraitVariants.length > 0 || portraitAssets.length > 1;
        return showControls ? (
          <ModalPortraitControls
            portraitGroups={portraitGroups}
            activeIndex={index}
            activeVariant={variant}
            alternateVariants={alternatePortraitVariants}
            isMobileViewport={isMobileViewport}
            onIndexChange={selectIndex}
            onVariantChange={(nextVariant) => select(nextVariant, 0)}
          />
        ) : null;
      }}
    />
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
  mediaPreviewCloseSignal,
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
        includeNaiPortraits={includeNaiPortraits}
        initialPortraitVariant={activeShareLanding?.portrait}
        isMobileViewport={isMobileViewport}
        mediaAction={mediaAction}
        onActivePortraitChange={onActivePortraitChange}
        mediaPreviewCloseSignal={mediaPreviewCloseSignal}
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
