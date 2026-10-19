'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { SafeMarkdown } from './SafeMarkdown';

export { isAllowedReadmeImageUrl } from './SafeMarkdown';

export interface SafeReadmeProps {
  source: string;
  allowedImageUrls: readonly string[];
}

/** Render release notes using the safe Markdown pipeline with README-specific anchors and placeholders. */
export function SafeReadme({ source, allowedImageUrls }: SafeReadmeProps) {
  const t = useTranslations(registryMessages);
  return (
    <SafeMarkdown
      fragmentIdPrefix="readme-"
      hiddenImageLabel={t("readme_image_hidden")}
      source={source}
      allowedImageUrls={allowedImageUrls}
    />
  );
}
