import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';

import { WorkshopConsumerPreview } from '@daoyuan/registry/ui/client/WorkshopConsumerPreview';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

export const revalidate = 31_536_000;
export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.openingPresets'),
    robots: { index: false, follow: false },
  };
}

export default function OpeningPresetsBridgePage() {
  return <WorkshopConsumerPreview publicPreview={readWorkshopRuntimeEnvironment() === 'production'} />;
}
