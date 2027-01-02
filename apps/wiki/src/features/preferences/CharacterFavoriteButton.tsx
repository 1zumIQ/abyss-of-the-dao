'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { FavoriteButton, type FavoriteButtonProps } from '@daoyuan/ui/favorite-button';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';

/** Toggles one character in this browser's favorites. */
export function CharacterFavoriteButton({
  characterName,
  favoriteId,
  onToggleFavorite,
  ...button
}: Pick<FavoriteButtonProps, 'appearance' | 'favorite' | 'className'> & Readonly<{
  characterName: string;
  favoriteId: WikiEntryId;
  onToggleFavorite: (id: WikiEntryId) => void;
}>) {
  const t = useTranslations(messages);
  return (
    <FavoriteButton
      {...button}
      label={t(button.favorite ? 'unfavoriteCharacter' : 'favoriteCharacter', { p0: characterName })}
      onFavoriteChange={() => onToggleFavorite(favoriteId)}
    />
  );
}
