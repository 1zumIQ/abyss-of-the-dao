'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import {
  type ReactNode,
  type Ref,
  useCallback,
  useMemo,
} from 'react';
import type { PortraitVariant } from '@daoyuan/content/character/domain';
import type { PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { MarkdownSection, type MarkdownTermLink } from '@/shared/terms/MarkdownSection';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import type { WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import { ModalVersionSelect } from "./ModalVersionSelect";
import { ShareButton, SharedFragmentHighlight } from '@daoyuan/sharing/ui';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import type { ModalOpeningImage } from '@/features/modal/navigation/RouteModalCoordinator';
import {
  ModalMedia,
  type ModalMediaRenderRequest,
} from '@daoyuan/modal/media';
import { ModalPortraitControls } from '@daoyuan/modal/portrait-controls';
import { prefetchWikiModalImageThumbnails, WikiModalMediaImage, WikiModalPortraitPreviewImage } from '../WikiModalImage';
import { messages } from '../messages';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import {
  characterEntryImageGroups,
  characterEntryPortraitVariants,
  characterEntryView,
  type CharacterEntry,
  type CharacterEntryView,
} from './character-entry';
import { CharacterEntryFacts } from './CharacterEntryFacts';

const NO_CHARACTER_NAMES: string[] = [];

export interface CharacterDetailContentProps {
  entry: CharacterEntry;
  /** The characters and Lore entries the body links, which `characterEntryTermLinks` answers. */
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  favorite: boolean;
  onToggleFavorite?: (id: WikiEntryId) => void;
  /** Switches a game version's character to another version; without it the version is a static tag. */
  onVersionChange?: (version: VersionKey, characterName: string) => void;
  /** The release switch of a Workshop character; without it the source is a static tag. */
  workshopRelease?: WorkshopReleaseChoice;
  availableVersions?: readonly VersionKey[];
  onNavigateCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchLoreLink?: (link: MarkdownTermLink, term: string) => void;
  shareLanding?: ShareLandingPayload;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  className?: string;
  showDesktopActions?: boolean;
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
  /** Whether page links in the entry's info open in a new tab, as an embed's do. */
  openLinksInNewTab?: boolean;
}

const noopToggleFavorite: NonNullable<CharacterDetailContentProps['onToggleFavorite']> = () => {};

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
  characterLinks,
  loreLinks,
  favorite,
  onToggleFavorite = noopToggleFavorite,
  onVersionChange,
  workshopRelease,
  availableVersions,
  onNavigateCharacterLink,
  onNavigateLoreLink,
  onIntentPrefetchCharacterLink,
  onIntentPrefetchLoreLink,
  shareLanding,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedMessageDismissSignal,
  className,
  showDesktopActions = true,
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
  const t = useTranslations(messages);
  const tWorkshop = useTranslations(workshopMessages);
  const view = useMemo(() => characterEntryView(entry), [entry]);
  // Share links belong to a game version's character.
  const version = entry.kind === 'builtin' ? entry.version : null;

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
          {entry.kind === 'workshop' ? (
            <WorkshopInfoButton
              entry={entry.workshop}
              openLinksInNewTab={openLinksInNewTab}
              className="c-character-modal__control-btn"
            />
          ) : null}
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
        role="region"
        aria-label={t('characterDetails')}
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
                {version === null ? (
                  workshopRelease ? (
                    <WorkshopReleaseSelect
                      release={workshopRelease}
                      className="c-character-modal__version-tag"
                      staticClassName="c-character-modal__version-tag--static"
                    />
                  ) : (
                    <span className="c-character-modal__version-tag c-character-modal__version-tag--static">
                      {tWorkshop('workshopSource')}
                    </span>
                  )
                ) : onVersionChange ? (
                  <ModalVersionSelect
                    version={version}
                    availableVersions={availableVersions}
                    onVersionChange={(nextVersion) => onVersionChange(nextVersion, view.name)}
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
          <CharacterEntryFacts entry={entry} openLinksInNewTab={openLinksInNewTab} />
        </div>
        <div
          ref={bodyRef}
          className="c-modal-portrait__body c-modal-cover__body"
          inert={isBodyHidden || undefined}
          aria-hidden={isBodyHidden || undefined}
        >
          <MarkdownSection
            sourceKind={entry.kind}
            value={view.body}
            characterNames={NO_CHARACTER_NAMES}
            excludeNames={currentExcludeNames}
            onNavigateCharacterLink={onNavigateCharacterLink}
            onNavigateLoreLink={onNavigateLoreLink}
            onIntentPrefetchCharacterLink={onIntentPrefetchCharacterLink}
            onIntentPrefetchLoreLink={onIntentPrefetchLoreLink}
            linkCharacters={linkCharacters}
            characterLinks={characterLinks}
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
