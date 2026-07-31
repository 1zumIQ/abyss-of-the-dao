'use client';

import type { ReactNode } from 'react';
import {
  hasWikiPortraitDimensions,
  type WikiPortraitSource,
} from '@/modules/catalog/character/contracts';
import {
  WikiImage as Image,
  type WikiImageProps as ImageProps,
} from '@/platform/image/client';
import { CharacterPortraitImage } from './CharacterPortraitImage';
import { useCharacterPortraitLoadState } from './character-portrait-load-state';

type CharacterPortraitHandoffProps = {
  portrait?: WikiPortraitSource;
  alt: string;
  fallbackText?: string;
  fallbackClassName?: string;
  className?: string;
  loadingFallback?: ReactNode;
  onLoad?: ImageProps['onLoad'];
  onError?: ImageProps['onError'];
};

export function CharacterPortraitHandoff({
  portrait,
  alt,
  fallbackText,
  fallbackClassName,
  className,
  loadingFallback,
  onLoad,
  onError,
}: CharacterPortraitHandoffProps) {
  const loadState = useCharacterPortraitLoadState(portrait?.url);
  const thumbnailUrl = loadState.originalLoaded ? undefined : loadState.thumbnailUrl;
  const previewSizingProps = hasWikiPortraitDimensions(portrait)
    ? { width: portrait.width, height: portrait.height }
    : { fill: true as const };

  return (
    <>
      {thumbnailUrl ? (
        <Image
          {...previewSizingProps}
          src={thumbnailUrl}
          alt=""
          aria-hidden="true"
          unoptimized
          className="c-character-portrait-handoff__thumbnail"
          loading="eager"
          decoding="async"
        />
      ) : null}
      {!thumbnailUrl && !loadState.originalLoaded ? loadingFallback : null}
      <CharacterPortraitImage
        key={portrait?.url}
        portrait={portrait}
        delivery="original"
        alt={alt}
        fallbackText={fallbackText}
        fallbackClassName={fallbackClassName}
        className={[
          'c-character-portrait-handoff__original',
          className,
        ].filter(Boolean).join(' ')}
        loading="eager"
        decoding="async"
        fetchPriority="high"
        onLoad={onLoad}
        onError={onError}
      />
    </>
  );
}
