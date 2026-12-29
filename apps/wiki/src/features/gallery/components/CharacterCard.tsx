'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { memo, type CSSProperties, type MouseEvent } from 'react';
import { Badge } from '@daoyuan/ui/badge';
import {
  displayRealmLabel,
} from '@daoyuan/content/character/domain';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { CharacterGenderSymbol } from '@/shared/character/CharacterGenderSymbol';
import { TextAvatar } from '@/shared/character/TextAvatar';
import type { CharacterCardApplausePill } from '@daoyuan/applause/ui';
import { useImageComponents } from '@daoyuan/ui/image/components';
import {
  decodedImageHandoffFrom,
  type DecodedImageHandoff,
} from '@/shared/character/portrait';
import {
  galleryHasFemalePortrait,
  galleryPreferredPortraitVariant,
  galleryPortraitFor,
  isBuiltinGalleryCharacter,
  type GalleryCharacter,
  type GallerySource,
} from '@/features/gallery/gallery';
import { galleryCharacterPath } from '@/features/gallery/gallery-source';
import { DEFAULT_PORTRAIT_PREFERENCES, type PortraitPreferences } from '@/features/preferences/preferences';
import { IntentLink } from '@daoyuan/ui/intent-prefetch-link';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';

export type CharacterCardRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

export type CardApplause = typeof CharacterCardApplausePill;

interface CharacterCardProps {
  CardApplause?: CardApplause;
  transitionName?: string;
  /** Initial reveal delay derived from the grid row and column; inactive outside the reveal window. */
  revealDelay?: string;
  /** The card's place in the site entrance wave, derived from the grid index. */
  entranceDelay?: string;
  character: GalleryCharacter;
  source: GallerySource;
  favorite: boolean;
  onToggleFavorite: (id: WikiEntryId) => void;
  onOpen: (character: GalleryCharacter, handoff?: DecodedImageHandoff) => void;
  onRouteIntent?: (target: CharacterCardRouteTarget) => void;
  routeTarget?: CharacterCardRouteTarget;
  getRouteTarget?: (character: GalleryCharacter) => CharacterCardRouteTarget;
  portraitPreferences?: PortraitPreferences;
  deferImage?: boolean;
  imageLoading?: 'eager' | 'lazy';
}

/** Card widths of the auto-filled grid, whose cards and gaps are smaller up to 45rem. Above 93.75rem they are those beside the open filter panel, which leaves the wider cards. */
const GALLERY_PORTRAIT_SIZES = [
  '(max-width: 19.9375rem) calc(100vw - 1.25rem)',
  '(max-width: 29.625rem) calc((100vw - 1.875rem) / 2)',
  '(max-width: 39.3125rem) calc((100vw - 2.5rem) / 3)',
  '(max-width: 45rem) calc((100vw - 3.125rem) / 4)',
  '(max-width: 50.5rem) calc((100vw - 3.25rem) / 3)',
  '(max-width: 62.625rem) calc((100vw - 5rem) / 4)',
  '(max-width: 74.75rem) calc((100vw - 6rem) / 5)',
  '(max-width: 86.875rem) calc((100vw - 7rem) / 6)',
  '(max-width: 93.75rem) 11.5rem',
  '(max-width: 105.5rem) 12.375rem',
  '(max-width: 112.625rem) calc((100vw - 56rem) / 4)',
  '(max-width: 124.75rem) calc((100vw - 57rem) / 5)',
  '(max-width: 136.875rem) calc((100vw - 58rem) / 6)',
  '11.5rem',
].join(', ');

const GALLERY_PORTRAIT_ASPECT_RATIO = 2 / 3;

type CharacterCardStyle = CSSProperties & { '--reveal-delay'?: string; '--entrance-delay'?: string };

/** Grid coordinates own named view-transition targets and staggered reveal and entrance delays. */
function cardStyle(transitionName?: string, revealDelay?: string, entranceDelay?: string): CharacterCardStyle | undefined {
  if (!transitionName && !revealDelay && !entranceDelay) return undefined;

  return {
    ...(transitionName ? { viewTransitionName: transitionName } : {}),
    ...(revealDelay ? { '--reveal-delay': revealDelay } : {}),
    ...(entranceDelay ? { '--entrance-delay': entranceDelay } : {}),
  };
}

function CharacterCardComponent({
  CardApplause,
  character,
  transitionName,
  revealDelay,
  entranceDelay,
  source,
  favorite,
  onToggleFavorite,
  onOpen,
  onRouteIntent,
  routeTarget: providedRouteTarget,
  getRouteTarget,
  portraitPreferences = DEFAULT_PORTRAIT_PREFERENCES,
  deferImage = false,
  imageLoading = 'lazy',
}: CharacterCardProps) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  const routeTarget = providedRouteTarget ?? getRouteTarget?.(character);
  const portraitVariant = galleryPreferredPortraitVariant(character, portraitPreferences);
  const portrait = deferImage ? undefined : galleryPortraitFor(character, portraitVariant);
  const affiliation = character.affiliation || t('unknownAffiliation');
  const summary = character.cardSummary;
  const canonicalHref = galleryCharacterPath(source, character);
  const href = routeTarget?.href ?? canonicalHref;
  const displayHref = routeTarget?.displayPath ?? canonicalHref;
  const resolvedRouteTarget = { href, displayPath: displayHref };

  return (
    <article style={cardStyle(transitionName, revealDelay, entranceDelay)} className={transitionName ? 'c-character-card c-grid-reflow-item' : 'c-character-card'} data-testid={`character-card-${character.name}`}>
      <IntentLink
        href={displayHref}
        prefetch={false}
        onIntent={() => onRouteIntent?.(resolvedRouteTarget)}
        className="c-character-card__open-btn"
        aria-label={t('viewCharacterDetails', { p0: character.name })}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (!isPlainPrimaryClick(event)) return;

          event.preventDefault();
          onOpen(
            character,
            decodedImageHandoffFrom(
              portrait?.url,
              event.currentTarget.querySelector<HTMLImageElement>('img'),
            ),
          );
        }}
      >
        <ThumbnailImage
          key={portrait?.url ?? `deferred:${character.entryId}`}
          source={portrait}
          sizes={GALLERY_PORTRAIT_SIZES}
          coverAspectRatio={GALLERY_PORTRAIT_ASPECT_RATIO}
          alt={character.name}
          fallback={(
            <TextAvatar alt={character.name} text={character.name.slice(0, 2)} />
          )}
          loading={imageLoading}
          decoding="async"
        />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <h2>{character.name}</h2>
              <CharacterGenderSymbol
                gender={character.gender}
                supportsFemalePortrait={galleryHasFemalePortrait(character)}
              />
            </div>
            <span className="c-character-card__affiliation" title={affiliation}>
              {affiliation}
            </span>
          </div>
          <p>{summary}</p>
          <div className="c-character-card__badges">
            <Badge variant="outline">{character.world}</Badge>
            <Badge variant="outline">{displayRealmLabel(character.realm, character.realmTier)}</Badge>
          </div>
        </div>
      </IntentLink>
      {CardApplause && isBuiltinGalleryCharacter(character) ? <CardApplause character={character} /> : null}
      <FavoriteButton
        characterName={character.name}
        favoriteId={character.entryId}
        favorite={favorite}
        onToggleFavorite={onToggleFavorite}
        size="compact"
        appearance="bookmark"
        className="c-character-card__favorite"
      />
    </article>
  );
}

export const CharacterCard = memo(CharacterCardComponent);
CharacterCard.displayName = 'CharacterCard';
