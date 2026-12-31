import type { Metadata } from 'next';
import { WorkshopHome } from '@/app/composition/WorkshopHome';
import type { WorkshopListRouteParams } from '@/app/composition/workshop-list-route';
import { workshopHomeMetadata } from '@/features/workshop-dataset/metadata';
import { parseLocale } from '@daoyuan/i18n/core';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// The Workshop source's home. It renders on demand without a Suspense
// boundary. Catalog content: refreshed on catalog change, see "Page refresh"
// in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<WorkshopListRouteParams> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    return locale ? workshopHomeMetadata(locale) : {};
  }));
}

export default function WorkshopHomePage({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return <WorkshopHome params={params} />;
}
