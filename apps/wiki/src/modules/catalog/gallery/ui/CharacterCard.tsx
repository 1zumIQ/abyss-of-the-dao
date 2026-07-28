/* eslint-disable @next/next/no-img-element -- Data-driven portraits need native load failure handling. */
import { memo, useState, type MouseEvent } from 'react';
import { Badge } from '@daoyuan/ui/badge';
import {
  characterImageFor,
  characterPortraitAssetFor,
  displayRealmLabel,
  hasFemalePortraitVariant,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { characterPath } from '@daoyuan/catalog/character/routes';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { FavoriteButton } from '@/modules/catalog/preferences/ui/FavoriteButton';
import { CharacterGenderSymbol } from '@/modules/catalog/character/ui';
import { CharacterCardApplausePill } from '@/modules/catalog/applause/ui';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { IntentPrefetchLink } from '@/shared/ui';

interface CharacterCardProps {
  character: GalleryCharacter;
  version: VersionKey;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: GalleryCharacter) => void;
  onIntentPrefetch?: (character: GalleryCharacter) => void;
  routeTarget?: {
    href: import('next').Route;
    displayPath?: import('next').Route;
  };
  portraitVariant?: PortraitVariant;
  deferImage?: boolean;
  imageLoading?: 'eager' | 'lazy';
}

function CharacterCardComponent({ character, version, favorite, onToggleFavorite, onOpen, onIntentPrefetch, routeTarget, portraitVariant, deferImage = false, imageLoading = 'lazy' }: CharacterCardProps) {
  const portraitAsset = characterPortraitAssetFor(character, portraitVariant);
  const imageCandidates = [
    portraitAsset.imageThumb,
    portraitAsset.image,
    character.imageThumb,
    characterImageFor(character, version),
  ]
    .filter((candidate): candidate is string => Boolean(candidate))
    .filter((candidate, index, candidates) => candidates.indexOf(candidate) === index);
  const affiliation = character.affiliation || '宗门/势力未载';
  const summary = character.cardSummary;
  const imageSetKey = `${character.id}:${imageCandidates.join('|')}`;
  const [imageFailureState, setImageFailureState] = useState({ imageSetKey, failedCount: 0 });
  const failedCount = imageFailureState.imageSetKey === imageSetKey ? imageFailureState.failedCount : 0;
  const image = !deferImage ? imageCandidates[failedCount] : undefined;
  const canonicalHref = characterPath(version, character.name) as import('next').Route;
  const href = routeTarget?.href ?? canonicalHref;
  const displayHref = routeTarget?.displayPath ?? canonicalHref;

  return (
    <article className="c-character-card" data-testid={`character-card-${character.name}`}>
      <IntentPrefetchLink
        href={href}
        as={displayHref}
        className="c-character-card__open-btn"
        aria-label={`查看 ${character.name} 详情`}
        onIntentPrefetch={() => onIntentPrefetch?.(character)}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

          event.preventDefault();
          onOpen(character);
        }}
      >
        {image ? <img src={image} alt={character.name} loading={imageLoading} decoding="async" onError={() => setImageFailureState((state) => ({ imageSetKey, failedCount: state.imageSetKey === imageSetKey ? state.failedCount + 1 : 1 }))} /> : <div className="c-text-avatar">{character.name.slice(0, 2)}</div>}
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <h2>{character.name}</h2>
              <CharacterGenderSymbol
                gender={character.gender}
                supportsFemalePortrait={hasFemalePortraitVariant(character)}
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
      </IntentPrefetchLink>
      <CharacterCardApplausePill character={character} />
      <FavoriteButton
        characterName={character.name}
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
