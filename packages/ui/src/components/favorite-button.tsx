'use client';

import { Star } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

export type FavoriteButtonProps = Readonly<{
  /** `bookmark` hangs from the upper-right corner of a positioned card; `star` is a round control among others. */
  appearance: 'bookmark' | 'star';
  favorite: boolean;
  /** Names the change a press makes, such as adding this entry to favorites. */
  label: string;
  onFavoriteChange: (favorite: boolean) => void;
  /** Why favorites cannot change now. The button is disabled and says so. */
  disabledReason?: string;
  className?: string;
}>;

/**
 * The favorite control of the Wiki and Workshop. Each app keeps its own favorites and passes their state in;
 * favorite-button.css draws both appearances.
 */
export function FavoriteButton({
  appearance,
  favorite,
  label,
  onFavoriteChange,
  disabledReason,
  className,
}: FavoriteButtonProps) {
  // Only a save made here pops the marker; a saved button that renders again (a card scrolled back into view, a
  // drawer reopened) stays still. See .is-popping in favorite-button.css.
  const [popping, setPopping] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'c-favorite-button',
        `c-favorite-button--${appearance}`,
        favorite && 'is-active',
        popping && 'is-popping',
        className,
      )}
      aria-label={label}
      aria-pressed={favorite}
      disabled={disabledReason !== undefined}
      // The round star names itself on hover; the bookmark sits on a cover and does not.
      title={disabledReason ?? (appearance === 'star' ? label : undefined)}
      onClick={() => {
        setPopping(!favorite);
        onFavoriteChange(!favorite);
      }}
      onAnimationEnd={(event) => {
        if (event.animationName.startsWith('c-favorite-')) setPopping(false);
      }}
    >
      <Star aria-hidden="true" />
    </Button>
  );
}
