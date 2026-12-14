import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { Suspense } from 'react';

import {
  ConsumerPublisherPage,
  ConsumerPublisherPageFallback,
} from '@daoyuan/registry/ui/client/ConsumerPublisherPage';

import { consumerPublisherPageCodec } from '@daoyuan/registry/domain/public-index-query';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import { messages } from '@/app/workshop/_lib/application-messages';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadPublicPublisher,
} from '../../../../../_lib/public-registry';
import { publicRegistryPageRead } from '../../../../../_lib/public-registry-page-read';
import { createWorkshopPageMetadata } from '../../../../../_lib/workshop-metadata';

interface PublisherPageProps {
  params: Promise<{ locale: string; publisherId: string }>;
}

export const revalidate = 31_536_000;

export function generateStaticParams() {
  return [];
}

const publisherPageData = Effect.fn('workshop.page.publisher-page-data')(function* (publisherId: string) {
  return yield* publicRegistryPageRead(() => loadPublicPublisher(publisherId, null));
});

export function generateMetadata({
  params,
}: PublisherPageProps): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { publisherId, locale: routeLocale } = yield* portStep(() => params);
    const locale = parseLocale(routeLocale) ?? DEFAULT_LOCALE;
    const projection = yield* publisherPageData(publisherId);
    const { publisher } = consumerPublisherPageCodec.decode(projection).data;
    return createWorkshopPageMetadata(
      {
        publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
        runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
      },
      workshopPublisherPagePath(publisher.publisherId),
      locale,
      {
        title: publisher.currentDisplayName,
        description: translate(messages, locale, 'metadata.publisherDescription', {
          publisher: publisher.currentDisplayName,
        }),
      },
    );
  }));
}

/**
 * Renders only the first publisher package page; the client walks the Registry
 * cursor chain from it, so the route stays ISR-cacheable.
 */
export default function PublisherPage({ params }: PublisherPageProps) {
  return runPromise(Effect.gen(function* () {
    const { publisherId } = yield* portStep(() => params);
    const projection = yield* publisherPageData(publisherId);
    return (
      <Suspense fallback={<ConsumerPublisherPageFallback />}>
        <ConsumerPublisherPage
          initialProjection={projection}
          publisherId={publisherId}
        />
      </Suspense>
    );
  }));
}
