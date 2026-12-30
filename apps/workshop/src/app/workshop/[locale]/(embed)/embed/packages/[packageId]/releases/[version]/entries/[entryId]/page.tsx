import '@/app/entry.css';
import '@daoyuan/release-presentation/ui/workshop-modal.css';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';
import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import { WorkshopConsumerPreview } from '@daoyuan/registry/ui/client/WorkshopConsumerPreview';
import { WorkshopModalContent } from '@daoyuan/registry/ui/client/WorkshopModalContent';
import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';
import { loadWorkshopModalEntry } from '@/platform/registry/materialized-runtime';
import { isConsumerPreviewPublic, tagEntryPreviewPage } from '@/platform/registry/public-cache-policy';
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
    requireWorkshopZone();
    const entry = decodeWorkshopPreviewRouteParams(yield* portStep(() => params));
    if (!entry) notFound();
    if (!isConsumerPreviewPublic()) return <WorkshopConsumerPreview entry={entry} />;

    const asset = yield* portStep(() => loadWorkshopModalEntry(entry));
    tagEntryPreviewPage(entry, asset !== null);
    if (!asset) notFound();
    return <WorkshopModalContent initialAsset={assertWorkshopBrowserJsonSize(asset)} />;
  }));
}
