import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { notFound } from 'next/navigation';

import { PublisherDetailData } from '@daoyuan/workshop-administration/ui/data/PublisherDetailData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parsePublisherAdministrationDetailQueries } from '../../_lib/query';

export default function PublisherAdministrationDetailPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ publisherId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const parsedPublisherId = publisherIdSchema.safeParse((yield* portStep(() => params)).publisherId);
    const queries = parsePublisherAdministrationDetailQueries((yield* portStep(() => searchParams)));
    if (!parsedPublisherId.success || !queries) notFound();
    return (
      <PublisherDetailData
        key={parsedPublisherId.data}
        publisherId={parsedPublisherId.data}
        queries={queries}
      />
    );
  }));
}
