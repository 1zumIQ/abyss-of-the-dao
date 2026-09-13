'use client';

import { Star } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';
import {
  CharacterActionButton,
  type CharacterActionButtonSize,
} from './CharacterActionButton';

interface FavoriteButtonProps {
  characterName: string;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  size?: CharacterActionButtonSize;
  appearance?: 'star' | 'bookmark';
  className?: string;
}

export function FavoriteButton({
  characterName,
  favorite,
  onToggleFavorite,
  size = 'standard',
  appearance = 'star',
  className = '',
}: FavoriteButtonProps) {
  return (
    <CharacterActionButton
      actionSize={size}
      className={cn(
        'c-favorite-button',
        `c-favorite-button--${appearance}`,
        favorite && 'is-active',
        className,
      )}
      aria-label={favorite ? `取消收藏 ${characterName}` : `收藏 ${characterName}`}
      aria-pressed={favorite}
      onClick={(e) => {
        e.stopPropagation();
        onToggleFavorite(characterName);
      }}
    >
      <Star
        aria-hidden="true"
        data-bookmark-marker={appearance === 'bookmark' ? 'true' : undefined}
        fill={favorite ? (appearance === 'bookmark' ? 'currentColor' : 'var(--gold-bright)') : 'none'}
        stroke={favorite && appearance === 'star' ? 'var(--gold-bright)' : 'currentColor'}
        className="size-5"
      />
    </CharacterActionButton>
  );
}
