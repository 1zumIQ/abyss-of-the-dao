'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { Badge } from '@daoyuan/ui/badge';
import type { ComponentProps } from 'react';

interface PackageTypeBadgeProps {
  type: 'dlc' | 'mod';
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
