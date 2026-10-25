'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { Badge } from '@daoyuan/ui/badge';

interface PackageTypeBadgeProps {
  type: 'dlc' | 'mod';
}

export function PackageTypeBadge({ type }: PackageTypeBadgeProps) {
  const t = useTranslations(registryMessages);
  return (
    <Badge variant={type === 'dlc' ? 'default' : 'secondary'}>
      {type === 'dlc' ? t("official_dlc") : t("community_mod")}
    </Badge>
  );
}
