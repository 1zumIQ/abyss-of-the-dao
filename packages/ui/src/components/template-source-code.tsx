'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';
import { uiMessages } from '@daoyuan/ui/messages';

/** A text with template code, as its author wrote it. */
export function TemplateSource({ source }: Readonly<{ source: string }>) {
  const t = useTranslations(uiMessages);
  return <CodeViewer name={t('sourceContent')} meta={useSourceFacts('EJS', source)} source={source} language="ejs" />;
}
