import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';

import { WorkshopConsumerPreview } from '@daoyuan/registry/ui/client/WorkshopConsumerPreview';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const revalidate = 31_536_000;
export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.openingPresets'),
      robots: { index: false, follow: false },
    };
  }));
}

export default function OpeningPresetsBridgePage() {
  return <WorkshopConsumerPreview publicPreview={readWorkshopRuntimeEnvironment() === 'production'} />;
}
