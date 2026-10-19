'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { Download } from 'lucide-react';

import {
  formatCompactCount,
  formatFullCount,
} from '@/modules/registry/domain/presentation';

export function PackageDownloadCount({
  count,
}: Readonly<{ count: number | null }>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const label = count === null
    ? t("download_count_unavailable")
    : t("downloads_value", { value1: formatFullCount(count, locale) });

  return (
    <span className="c-package-download-count" aria-label={label} title={label}>
      <Download aria-hidden="true" />
      <span aria-hidden="true">
        {count === null ? '—' : formatCompactCount(count, locale)}
      </span>
    </span>
  );
}
