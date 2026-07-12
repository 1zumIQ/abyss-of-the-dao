/* eslint-disable @next/next/no-img-element -- Data-driven portraits need native load failure handling. */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { characterImageFor, characterPortraitAssetFor, displayRealmLabel, hasFemalePortraitVariant } from '../domain/character';
import { characterPath } from '../domain/characterRoute';
import { characterCardSummary } from '../domain/characterSummary';
import type { CharacterRecord, PortraitVariant } from '../domain/character';
import type { VersionKey } from '../config/versions';
import { FavoriteButton } from './FavoriteButton';
import { CharacterGenderSymbol } from './CharacterGenderSymbol';
import { ApplauseButton } from './ApplauseButton';
import { CharacterCardRankBadge } from './CharacterCardRankBadge';

export type CharacterPrefetchTrigger = 'viewport' | 'intent';

interface CharacterCardProps {
  character: CharacterRecord;
  version: VersionKey;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: CharacterRecord) => void;
  onPrefetch?: (character: CharacterRecord, trigger: CharacterPrefetchTrigger) => void;
  routeTarget?: {
    href: import('next').Route;
    displayPath?: import('next').Route;
  };
  portraitVariant?: PortraitVariant;
  deferImage?: boolean;
  imageLoading?: 'eager' | 'lazy';
}

function CharacterCardComponent({ character, version, favorite, onToggleFavorite, onOpen, onPrefetch, routeTarget, portraitVariant, deferImage = false, imageLoading = 'lazy' }: CharacterCardProps) {
  const openLinkRef = useRef<HTMLAnchorElement>(null);
  const prefetchedTriggerRef = useRef<CharacterPrefetchTrigger | null>(null);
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
  const summary = characterCardSummary(character);
  const imageSetKey = `${character.id}:${imageCandidates.join('|')}`;
  const [imageFailureState, setImageFailureState] = useState({ imageSetKey, failedCount: 0 });
  const failedCount = imageFailureState.imageSetKey === imageSetKey ? imageFailureState.failedCount : 0;
  const image = !deferImage ? imageCandidates[failedCount] : undefined;
  const canonicalHref = characterPath(version, character.name);
  const href = routeTarget?.href ?? canonicalHref;
  const displayHref = routeTarget?.displayPath ?? canonicalHref;
  const prefetchKey = `${imageSetKey}:${href}`;
  const prefetchRoute = useCallback((trigger: CharacterPrefetchTrigger) => {
    if (!onPrefetch) return;
    const prefetchedTrigger = prefetchedTriggerRef.current;
    if (prefetchedTrigger === 'intent' || (prefetchedTrigger === 'viewport' && trigger === 'viewport')) return;
    prefetchedTriggerRef.current = trigger;
    onPrefetch(character, trigger);
  }, [character, onPrefetch]);

  useEffect(() => {
    prefetchedTriggerRef.current = null;
  }, [prefetchKey]);

  useEffect(() => {
    const link = openLinkRef.current;
    if (!link || !onPrefetch || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        prefetchRoute('viewport');
        observer.disconnect();
      }
    }, { rootMargin: '25% 0px' });

    observer.observe(link);
    return () => observer.disconnect();
  }, [onPrefetch, prefetchRoute]);

  return (
    <article className="c-character-card" data-testid={`character-card-${character.name}`}>
      <Link
        ref={openLinkRef}
        href={href}
        as={displayHref}
        prefetch={false}
        className="c-character-card__open-btn"
        aria-label={`查看 ${character.name} 详情`}
        onMouseEnter={() => prefetchRoute('intent')}
        onFocus={() => prefetchRoute('intent')}
        onTouchStart={() => prefetchRoute('intent')}
        onClick={(event) => {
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
      </Link>
      <div className="c-character-card__applause-actions">
        <CharacterCardRankBadge characterId={character.id} />
        <ApplauseButton character={character} size="compact" />
      </div>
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
