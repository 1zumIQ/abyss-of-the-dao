'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { Badge } from '@daoyuan/ui/badge';
import type { ComponentProps } from 'react';

interface PackageTypeBadgeProps {
  type: WorkshopPackageType;
  size?: ComponentProps<typeof Badge>['size'];
  /** "MOD"/"DLC" on covers and cards; "Community MOD"/"Official DLC" where the work is introduced, as on a review's hero. */
  label?: 'short' | 'long';
}

export function PackageTypeBadge({ type, size, label = 'short' }: PackageTypeBadgeProps) {
  const t = useTranslations(releasePresentationMessages);
  const text = type === 'dlc'
    ? t(label === 'long' ? "official_dlc_long" : "official_dlc")
    : t(label === 'long' ? "community_mod_long" : "community_mod");
  return (
    <Badge size={size} variant={type === 'dlc' ? 'default' : 'secondary'}>
      {text}
    </Badge>
  );
}
