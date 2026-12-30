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
import type { WikiShare } from '@daoyuan/sharing/domain';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import type { CatalogTermLink } from '@daoyuan/content/terms/domain';
import type { RenderedMarkdownBody } from '@daoyuan/term-popover/markdown';
import type { BodyLinkSources } from '@/shared/catalog/body-link-sources';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { showsNewestRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import { ModalVersionSelect } from "./ModalVersionSelect";
import { SharedFragmentHighlight, SharedMessage, SharedMessageDismissProvider } from '@daoyuan/sharing/ui';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import type { ModalOpeningImage } from '@/features/modal/navigation/RouteModalCoordinator';
import {
  ModalMedia,
  type ModalMediaRenderRequest,
} from '@daoyuan/modal/media';
import {
  ModalPortraitControls,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import { prefetchWikiModalImageThumbnails, WikiModalMediaImage, WikiModalPortraitPreviewImage } from '../WikiModalImage';
import { messages } from '../messages';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import {
  characterEntryBodySource,
  characterEntryPortraitVariants,
  characterEntryView,
  isCharacterEntryShare,
  type CharacterEntry,
  type CharacterEntryView,
} from './character-entry';
import { CharacterEntryFacts } from './CharacterEntryFacts';


export interface CharacterDetailContentProps {
  entry: CharacterEntry;
  /** What a builtin character's body links, of its version's characters and Lore. */
  bodyLinks?: BodyLinkSources;
  /** The body its page rendered; absent for a release the reader switched to. */
  body?: RenderedMarkdownBody;
  /** Switches a game version's character to another version; without it the version is a static tag. */
  onVersionChange?: (version: VersionKey, characterName: string) => void;
  /** The release switch of a Workshop character; without it the source is a static tag. */
  workshopRelease?: WorkshopReleaseChoice;
  availableVersions?: readonly VersionKey[];
  onNavigateCharacterLink?: (link: CatalogTermLink, term: string) => void;
  onNavigateLoreLink?: (link: CatalogTermLink, term: string) => void;
  onIntentPrefetchCharacterLink?: (link: CatalogTermLink, term: string) => void;
  onIntentPrefetchLoreLink?: (link: CatalogTermLink, term: string) => void;
  shareLanding?: WikiShare;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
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
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  onActivePortraitChange?: (portrait: PortraitAsset) => void;
  /** Whether page links in the entry's info open in a new tab, as an embed's do. */
  openLinksInNewTab?: boolean;
}

type CharacterPortraitMediaProps = Pick<
  CharacterDetailContentProps,
  | 'activePortraitVariant'
  | 'entry'
  | 'excludedPortraitThemes'
  | 'isMobileViewport'
  | 'mediaAction'
  | 'mediaPreviewCloseSignal'
  | 'onActivePortraitChange'
  | 'onPortraitVariantChange'
  | 'openingImage'
> & { initialPortraitVariant?: PortraitVariant; view: CharacterEntryView };

function CharacterPortraitMedia({
  activePortraitVariant,
  entry,
  excludedPortraitThemes,
  initialPortraitVariant,
  isMobileViewport = false,
  mediaAction,
  mediaPreviewCloseSignal,
  onActivePortraitChange,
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
  // A Workshop character's images keep their authored order, because their themes name no variant.
  const groups = useMemo(() => (
    entry.kind === 'builtin'
      ? projectCharacterModalImageGroups(portraits, locale)
      : projectDefaultModalImageGroups(portraits, locale)
  ), [entry.kind, portraits, locale]);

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
      openingImageUrl={openingImage?.handoff?.sourceUrl}
      activeGroupId={activePortraitVariant}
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
      onSelectionChange={({ groupId }) => {
        const variant = groupId as PortraitVariant;
        if (variant !== effectivePortraitVariant) {
          onPortraitVariantChange?.(variant);
        }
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
  bodyLinks,
  body,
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
  onPortraitVariantChange,
  onActivePortraitChange,
  openLinksInNewTab,
}: CharacterDetailContentProps) {
  const t = useTranslations(messages);
  const tWorkshop = useTranslations(workshopMessages);
  const view = useMemo(() => characterEntryView(entry), [entry]);
  const version = entry.kind === 'builtin' ? entry.version : null;

  const bodySource = useMemo(() => characterEntryBodySource(entry, bodyLinks), [bodyLinks, entry]);
  // A sharer's words are about the release their link opens.
  const activeShareLanding = shareLanding && showsNewestRelease(workshopRelease) && isCharacterEntryShare(shareLanding, entry)
    ? shareLanding
    : undefined;
  const showFemalePortraitToggle = characterEntryPortraitVariants(entry).female;
  const sharedFragment = activeShareLanding?.fragment;
  const sharedMessage = activeShareLanding?.message;

  return (
    <div className="c-character-detail-content c-modal-portrait__layout">
      <CharacterPortraitMedia
        activePortraitVariant={activePortraitVariant}
        entry={entry}
        view={view}
        excludedPortraitThemes={excludedPortraitThemes}
        initialPortraitVariant={activeShareLanding?.kind === 'character' ? activeShareLanding.portrait : undefined}
        isMobileViewport={isMobileViewport}
        mediaAction={mediaAction}
        onActivePortraitChange={onActivePortraitChange}
        mediaPreviewCloseSignal={mediaPreviewCloseSignal}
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
          <div className="c-character-modal__header c-modal-portrait__heading">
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
          <SharedMessage share={activeShareLanding} />
          <SharedMessageDismissProvider signal={sharedMessageDismissSignal}>
            <MarkdownSection
              source={bodySource}
              body={body}
              onNavigateCharacterLink={onNavigateCharacterLink}
              onNavigateLoreLink={onNavigateLoreLink}
              onIntentPrefetchCharacterLink={onIntentPrefetchCharacterLink}
              onIntentPrefetchLoreLink={onIntentPrefetchLoreLink}
              onFragmentSelectionChange={onFragmentSelectionChange}
              isFragmentShareOpen={isFragmentShareOpen}
              sharedFragment={sharedFragment}
              sharedMessage={sharedMessage}
              SharedFragmentHighlightComponent={SharedFragmentHighlight}
            />
          </SharedMessageDismissProvider>
        </div>
      </div>
    </div>
  );
}
