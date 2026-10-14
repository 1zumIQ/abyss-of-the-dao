'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import {
  workshopPackageTagLabel,
  type WorkshopPackageTagId,
} from '@/modules/content/domain/package-tags';

import { RegistryBadge } from './RegistryBadge';

export function PackageTags({
  tags,
}: Readonly<{
  tags: readonly WorkshopPackageTagId[];
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  if (tags.length === 0) return null;
  return (
    <ul aria-label={t("theme_tags")} className="c-pub-tags">
      {tags.map((tag) => (
        <li key={tag}>
          <RegistryBadge tone="outline">{workshopPackageTagLabel(tag, locale)}</RegistryBadge>
        </li>
      ))}
    </ul>
  );
}
