import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CharacterActionButton,
  type CharacterActionButtonSize,
} from './CharacterActionButton';

interface FavoriteButtonProps {
  characterName: string;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  size?: CharacterActionButtonSize;
  className?: string;
}

export function FavoriteButton({
  characterName,
  favorite,
  onToggleFavorite,
  size = 'standard',
  className = '',
}: FavoriteButtonProps) {
  return (
    <CharacterActionButton
      actionSize={size}
      className={cn('c-favorite-button', favorite && 'is-active', className)}
      aria-label={favorite ? `取消收藏 ${characterName}` : `收藏 ${characterName}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggleFavorite(characterName);
      }}
    >
      <Star
        aria-hidden="true"
        fill={favorite ? 'var(--gold-bright)' : 'none'}
        stroke={favorite ? 'var(--gold-bright)' : 'currentColor'}
        className="size-5"
      />
    </CharacterActionButton>
  );
}
