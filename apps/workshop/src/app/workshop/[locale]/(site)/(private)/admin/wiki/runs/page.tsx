import { notFound } from 'next/navigation';

import { WikiRunsData } from '@daoyuan/workshop-administration/ui/wiki/WikiRunsData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parseWikiRunsPageQuery } from '../../_lib/wiki-query';

export default function WorkshopWikiRunsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const query = parseWikiRunsPageQuery((yield* portStep(() => searchParams)));
    if (!query) notFound();
    return <WikiRunsData query={query} />;
  }));
}
