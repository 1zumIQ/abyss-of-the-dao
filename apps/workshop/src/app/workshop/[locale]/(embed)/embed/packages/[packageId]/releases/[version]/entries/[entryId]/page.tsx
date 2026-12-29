import '@/app/entry.css';
import '@daoyuan/release-presentation/ui/workshop-modal.css';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';
import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import { WorkshopConsumerPreview } from '@daoyuan/registry/ui/client/WorkshopConsumerPreview';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;
export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.entryPreview'),
    };
  }));
}

export default function WorkshopModalEntryEmbedPage({ params }: Readonly<{
  params: Promise<WorkshopModalEntryRouteParams>;
}>) {
  return runPromise(Effect.gen(function* () {
    const entry = decodeWorkshopPreviewRouteParams((yield* portStep(() => params)));
    if (!entry) notFound();
    return <WorkshopConsumerPreview entry={entry} publicPreview={readWorkshopRuntimeEnvironment() === 'production'} />;
  }));
}
