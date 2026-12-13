import { notFound } from 'next/navigation';

import { CleanupData } from '@daoyuan/workshop-administration/ui/data/CleanupData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { parseCleanupAdministrationQueries } from '../_lib/cleanup-query';

export default function WorkshopCleanupAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const queries = parseCleanupAdministrationQueries((yield* portStep(() => searchParams)));
    if (!queries) notFound();
    return <CleanupData queries={queries} />;
  }));
}
