'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { registryMessages } from '@daoyuan/registry/messages';

import { Badge } from '@daoyuan/ui/badge';
import type { ComponentProps } from 'react';

interface PackageTypeBadgeProps {
  type: WorkshopPackageType;
  size?: ComponentProps<typeof Badge>['size'];
}

export function PackageTypeBadge({ type, size }: PackageTypeBadgeProps) {
  const t = useTranslations(registryMessages);
  return (
    <Badge size={size} variant={type === 'dlc' ? 'default' : 'secondary'}>
      {type === 'dlc' ? t("official_dlc") : t("community_mod")}
    </Badge>
  );
}
