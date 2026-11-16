'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { Download } from 'lucide-react';

import {
  formatCompactCount,
  formatFullCount,
} from '@daoyuan/registry/domain/presentation';

export function PackageDownloadCount({
  count,
  format = 'compact',
}: Readonly<{
  count: number | null;
  /** Cards set every digit with group separators; headers keep the compact form. */
  format?: 'compact' | 'full';
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const fullCount = count === null ? null : formatFullCount(count, locale);
  const label = fullCount === null
    ? t("download_count_unavailable")
    : t("downloads_value", { value1: fullCount });

  return (
    <span className="c-package-download-count" aria-label={label} title={label}>
      <Download aria-hidden="true" />
      <span aria-hidden="true">
        {count === null ? '—' : format === 'full' ? fullCount : formatCompactCount(count, locale)}
      </span>
    </span>
  );
}
