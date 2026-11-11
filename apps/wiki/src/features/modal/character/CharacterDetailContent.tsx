'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import {
  type ReactNode,
  type Ref,
  useCallback,
  useMemo,
} from 'react';
import type {
  CharacterRecord,
  PortraitAsset,
  PortraitVariant,
} from '@daoyuan/content/character/domain';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { MarkdownSection, type MarkdownTermLink } from '@/shared/terms/MarkdownSection';
import { ModalVersionSelect } from "./ModalVersionSelect";
import { ShareButton, SharedFragmentHighlight } from '@daoyuan/sharing/ui';
import { buildCharacterTermLinks } from '@daoyuan/content/terms/domain';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import type { ModalOpeningImage } from '@/features/modal/navigation/RouteModalCoordinator';
import {
  ModalMedia,
  type ModalMediaRenderRequest,
} from '@daoyuan/modal/media';
import { ModalPortraitControls } from '@daoyuan/modal/portrait-controls';
import { prefetchWikiModalImageThumbnails, WikiModalMediaImage, WikiModalPortraitPreviewImage } from '../WikiModalImage';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import {
  characterEntryImageGroups,
  characterEntryPortraitVariants,
  characterEntryView,
  type CharacterEntry,
  type CharacterEntryView,
} from './character-entry';
import { CharacterEntryFacts } from './CharacterEntryFacts';

const EMPTY_LINKABLE_CHARACTERS: readonly Pick<CharacterRecord, 'name' | 'aliases'>[] = [];
const NO_CHARACTER_LINKS: readonly MarkdownTermLink[] = [];

export interface CharacterDetailContentProps {
  entry: CharacterEntry;
  linkableCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  navigationCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  favorite: boolean;
  onToggleFavorite?: (id: WikiEntryId) => void;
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
  summaryRef?: Ref<HTMLDivElement>;
  bodyRef?: Ref<HTMLDivElement>;
  isBodyHidden?: boolean;
  mobileActionMenu?: ReactNode;
  mediaAction?: ReactNode;
  isMobileViewport?: boolean;
  excludedPortraitThemes?: ReadonlySet<string>;
  activePortraitVariant?: PortraitVariant;
  sharePortraitVariant?: PortraitVariant;
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  activePortraitIndex?: number;
  onPortraitIndexChange?: (index: number) => void;
  onActivePortraitChange?: (portrait: PortraitAsset) => void;
  /** Whether page links in the facts open in a new tab, as an embed's do. */
  openLinksInNewTab?: boolean;
}

const noopToggleFavorite: NonNullable<CharacterDetailContentProps['onToggleFavorite']> = () => {};
const noopVersionChange: NonNullable<CharacterDetailContentProps['onVersionChange']> = () => {};
const noopNavigate: NonNullable<CharacterDetailContentProps['onNavigate']> = () => {};

type CharacterPortraitMediaProps = Pick<
  CharacterDetailContentProps,
  | 'activePortraitIndex'
  | 'activePortraitVariant'
  | 'entry'
  | 'excludedPortraitThemes'
  | 'isMobileViewport'
  | 'mediaAction'
  | 'mediaPreviewCloseSignal'
  | 'onActivePortraitChange'
  | 'onPortraitIndexChange'
  | 'onPortraitVariantChange'
  | 'openingImage'
> & { initialPortraitVariant?: PortraitVariant; view: CharacterEntryView };

function CharacterPortraitMedia({
  activePortraitIndex,
  activePortraitVariant,
  entry,
  excludedPortraitThemes,
  initialPortraitVariant,
  isMobileViewport = false,
  mediaAction,
  mediaPreviewCloseSignal,
  onActivePortraitChange,
  onPortraitIndexChange,
  onPortraitVariantChange,
  openingImage,
  view: { name, stateKey, images },
}: CharacterPortraitMediaProps) {
  const { locale } = useLocale();
  const effectivePortraitVariant = activePortraitVariant ?? initialPortraitVariant ?? 'male';
  const portraits = useMemo(() => images.filter((image) => (
    image.url.trim().length > 0
    && !excludedPortraitThemes?.has(image.theme)
  )), [images, excludedPortraitThemes]);
  const groups = useMemo(
    () => characterEntryImageGroups(entry.kind, portraits, locale),
    [entry.kind, portraits, locale],
  );

  const renderPortrait = useCallback((request: ModalMediaRenderRequest<PortraitAsset>) => (
    <WikiModalMediaImage
      request={request}
      handoff={
        request.presentation === 'main'
        && openingImage?.portrait.url === request.image.url
          ? openingImage.handoff
          : undefined
      }
    />
  ), [openingImage]);
  const { getImageRequest } = useImageAdapter();
  const warmPortraits = useCallback((images: readonly PortraitAsset[]) => (
    prefetchWikiModalImageThumbnails(images, getImageRequest)
  ), [getImageRequest]);

  return (
    <ModalMedia
      key={stateKey}
      label={name}
      groups={groups}
      activeGroupId={activePortraitVariant}
      activeIndex={activePortraitIndex}
      defaultGroupId={effectivePortraitVariant}
      renderImage={renderPortrait}
      warmImages={warmPortraits}
      fallback={(
        <TextAvatar
          alt={name}
          text={name.slice(0, 2)}
          className="c-character-modal__media-image c-text-avatar--large"
        />
      )}
      className="c-character-modal__media c-modal-portrait__media"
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
      renderControls={(controls) => {
        const showControls = controls.groups.length > 1
          || (controls.groups[0]?.images.length ?? 0) > 1;
        return showControls ? (
          <ModalPortraitControls
            controls={controls}
            isMobileViewport={isMobileViewport}
            renderPreviewImage={(request) => (
              <WikiModalPortraitPreviewImage request={request} />
            )}
          />
        ) : null;
      }}
    />
  );
}

export function CharacterDetailContent({
  entry,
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
  summaryRef,
  bodyRef,
  isBodyHidden = false,
  mobileActionMenu,
  mediaAction,
  isMobileViewport = false,
  excludedPortraitThemes,
  activePortraitVariant,
  sharePortraitVariant,
  onPortraitVariantChange,
  activePortraitIndex,
  onPortraitIndexChange,
  onActivePortraitChange,
  openLinksInNewTab,
}: CharacterDetailContentProps) {
  const tWorkshop = useTranslations(workshopMessages);
  const view = useMemo(() => characterEntryView(entry), [entry]);
  // Term links, share links and the version select belong to a game version's character.
  const version = entry.kind === 'builtin' ? entry.version : null;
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
    () => (version === null ? NO_CHARACTER_LINKS : buildCharacterTermLinks(version, effectiveLinkableCharacters)),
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
    () => new Set([view.name, ...view.aliases.filter(Boolean)]),
    [view.name, view.aliases],
  );
  const activeShareLanding = shareLanding?.name === view.name && shareLanding.version === version
    ? shareLanding
    : undefined;
  const showFemalePortraitToggle = characterEntryPortraitVariants(entry).female;
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding?.message;

  return (
    <div className={['c-character-detail-content', 'c-modal-portrait__layout', className].filter(Boolean).join(' ')}>
      {showDesktopActions ? (
        <div className="c-character-detail-content__actions">
          {version === null ? null : (
            <ShareButton characterName={view.name} version={version} portrait={sharePortraitVariant} />
          )}
          <FavoriteButton
            characterName={view.name}
            favoriteId={view.entryId}
            favorite={favorite}
            onToggleFavorite={onToggleFavorite}
            className="c-character-modal__control-btn"
          />
        </div>
      ) : null}

      <CharacterPortraitMedia
        activePortraitIndex={activePortraitIndex}
        activePortraitVariant={activePortraitVariant}
        entry={entry}
        view={view}
        excludedPortraitThemes={excludedPortraitThemes}
        initialPortraitVariant={activeShareLanding?.portrait}
        isMobileViewport={isMobileViewport}
        mediaAction={mediaAction}
        onActivePortraitChange={onActivePortraitChange}
        mediaPreviewCloseSignal={mediaPreviewCloseSignal}
        onPortraitIndexChange={onPortraitIndexChange}
        onPortraitVariantChange={onPortraitVariantChange}
        openingImage={openingImage}
      />

      <div
        ref={contentRef}
        className={['c-character-modal__content', 'c-modal-portrait__content', 'c-scroll-region', contentClassName]
          .filter(Boolean)
          .join(' ')}
      >
        <div ref={summaryRef} className="c-character-modal__summary c-modal-portrait__summary">
          <div className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row">
                <h2><SearchHighlightedText text={view.name} /></h2>
                <CharacterGenderSymbol
                  gender={view.gender}
                  supportsFemalePortrait={showFemalePortraitToggle}
                />
                {showVersionSelect && version !== null ? (
                  <ModalVersionSelect
                    version={version}
                    availableVersions={availableVersions}
                    onVersionChange={(nextVersion) => onVersionChange(nextVersion, view.name)}
                  />
                ) : (
                  <span className="c-character-modal__version-tag c-character-modal__version-tag--static">
                    {version === null ? tWorkshop('workshopSource') : VERSION_LABELS[version]}
                  </span>
                )}
              </div>
            </div>
            {mobileActionMenu}
          </div>
          <CharacterEntryFacts entry={entry} openLinksInNewTab={openLinksInNewTab} />
        </div>
        <div
          ref={bodyRef}
          className="c-modal-portrait__body c-modal-cover__body"
          inert={isBodyHidden || undefined}
          aria-hidden={isBodyHidden || undefined}
        >
          <MarkdownSection
            value={view.body}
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
    </div>
  );
}
