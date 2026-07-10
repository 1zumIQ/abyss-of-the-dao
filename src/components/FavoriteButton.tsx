import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FavoriteButtonProps {
  characterName: string;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  className?: string;
}

export function FavoriteButton({
  characterName,
  favorite,
  onToggleFavorite,
  className = '',
}: FavoriteButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={`c-favorite-button ${favorite ? 'is-active' : ''} ${className}`.trim()}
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
    </Button>
  );
}
