'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';
import { FavoriteButton, type FavoriteButtonProps } from '@daoyuan/ui/favorite-button';
import { useToast } from '@daoyuan/ui/toast';

import {
  favoritesBlockedMessage,
  setFavoritePackage,
  useFavoritePackagesStatus,
  useIsFavoritePackage,
} from './use-favorite-packages';

/** Toggles one package in this browser's favorites: the ribbon on a directory card, the star on a package page. */
export function PackageFavoriteButton({
  packageId,
  displayName,
  appearance,
}: Readonly<{
  packageId: string;
  displayName: string;
}> & Pick<FavoriteButtonProps, 'appearance'>) {
  const t = useTranslations(registryMessages);
  const { showToast } = useToast();
  const favorite = useIsFavoritePackage(packageId);
  const blocked = favoritesBlockedMessage(useFavoritePackagesStatus());
  return (
    <FavoriteButton
      appearance={appearance}
      favorite={favorite}
      label={t(favorite ? "remove_value_from_favorites" : "add_value_to_favorites", { value1: displayName })}
      disabledReason={blocked === null ? undefined : t(blocked)}
      onFavoriteChange={(next) => {
        if (!setFavoritePackage(packageId, next)) {
          showToast({ message: t("favorite_could_not_be_saved"), description: t("favoritesStayInThisBrowser"), tone: 'error' });
        }
      }}
    />
  );
}
