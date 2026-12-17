import { notFound } from 'next/navigation';

import { PublishersData } from '@daoyuan/workshop-administration/ui/data/PublishersData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parsePublisherListQuery } from '@/app/workshop/_lib/governance-query';

export default function PublisherAdministrationListPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const query = parsePublisherListQuery((yield* portStep(() => searchParams)));
    if (!query) notFound();
    return <PublishersData query={query} />;
  }));
}
