import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import {
  ConsumerPublisherPage,
  ConsumerPublisherPageFallback,
} from '@daoyuan/registry/ui/client/ConsumerPublisherPage';

import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import { messages } from '@/app/workshop/_lib/application-messages';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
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

// As the directory's page: its scope is URL state, which the document ignores.
export const dynamic = 'force-static';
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
    const { publisher } = projection.data;
    return createWorkshopPageMetadata(
      process.env.PUBLIC_SITE_ORIGIN,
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
      <NavigationSuspense fallback={<ConsumerPublisherPageFallback />}>
        <ConsumerPublisherPage
          initialProjection={projection}
          publisherId={publisherId}
        />
      </NavigationSuspense>
    );
  }));
}
