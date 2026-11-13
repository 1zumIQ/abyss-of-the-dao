'use client';

import { Star } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';
import { Button } from '@daoyuan/ui/button';
import { useToast } from '@daoyuan/ui/toast';

import {
  setFavoritePackage,
  useFavoritePackagesStatus,
  useIsFavoritePackage,
} from './use-favorite-packages';

/**
 * Toggles one package in this browser's favorites. Cards place it among their
 * utilities; the package page places it beside its actions.
 */
export function PackageFavoriteButton({
  packageId,
  displayName,
}: Readonly<{
  packageId: string;
  displayName: string;
}>) {
  const t = useTranslations(registryMessages);
  const { showToast } = useToast();
  const status = useFavoritePackagesStatus();
  const favorite = useIsFavoritePackage(packageId);
  const label = favorite
    ? t("remove_value_from_favorites", { value1: displayName })
    : t("add_value_to_favorites", { value1: displayName });
  const blockedReason = status === 'unreadable'
    ? t("saved_favorites_in_this_browser_could_not_be_read")
    : status === 'unavailable'
      ? t("favorites_need_browser_storage_which_is_unavailable_here")
      : null;
  return (
    <Button
      className="c-pub-favorite"
      size="icon-sm"
      variant="ghost"
      type="button"
      aria-pressed={favorite}
      aria-label={label}
      title={blockedReason ?? label}
      disabled={status !== 'ready'}
      onClick={() => {
        if (!setFavoritePackage(packageId, !favorite)) {
          showToast({ message: t("favorite_could_not_be_saved"), tone: 'error' });
        }
      }}
    >
      <Star aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
    </Button>
  );
}
