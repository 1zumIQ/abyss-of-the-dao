'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { Star } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import {
  CharacterActionButton,
  type CharacterActionButtonSize,
} from "./CharacterActionButton";

interface FavoriteButtonProps {
  characterName: string;
  favoriteId: WikiEntryId;
  favorite: boolean;
  onToggleFavorite: (id: WikiEntryId) => void;
  size?: CharacterActionButtonSize;
  appearance?: 'star' | 'bookmark';
  className?: string;
}

export function FavoriteButton({
  characterName,
  favoriteId,
  favorite,
  onToggleFavorite,
  size = 'standard',
  appearance = 'star',
  className = '',
}: FavoriteButtonProps) {
  const t = useTranslations(messages);
  return (
    <CharacterActionButton
      actionSize={size}
      className={cn(
        'c-favorite-button',
        `c-favorite-button--${appearance}`,
        favorite && 'is-active',
        className,
      )}
      aria-label={favorite ? t('unfavoriteCharacter', { p0: characterName }) : t('favoriteCharacter', { p0: characterName })}
      aria-pressed={favorite}
      onClick={(e) => {
        e.stopPropagation();
        onToggleFavorite(favoriteId);
      }}
    >
      <Star
        aria-hidden="true"
        data-bookmark-marker={appearance === 'bookmark' ? 'true' : undefined}
        // Both appearances draw an outline star; the saved state lives in the button's fill (favorites.css).
        fill={favorite && appearance === 'bookmark' ? 'currentColor' : 'none'}
        stroke="currentColor"
        className="size-5"
      />
    </CharacterActionButton>
  );
}
