'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  workshopPackageTagLabel,
} from '@daoyuan/registry/domain/package-tags';
import {
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';

import { Badge } from '@daoyuan/ui/badge';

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
          <Badge variant="outline">{workshopPackageTagLabel(tag, locale)}</Badge>
        </li>
      ))}
    </ul>
  );
}
