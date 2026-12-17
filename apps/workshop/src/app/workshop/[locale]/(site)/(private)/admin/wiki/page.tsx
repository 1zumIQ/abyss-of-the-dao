import { notFound } from 'next/navigation';

import { WikiQueueData } from '@daoyuan/workshop-administration/ui/wiki/WikiQueueData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parseWikiQueueQuery } from '@/app/workshop/_lib/wiki-query';

export default function WorkshopWikiQueuePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const query = parseWikiQueueQuery((yield* portStep(() => searchParams)));
    if (!query) notFound();
    return <WikiQueueData query={query} />;
  }));
}
