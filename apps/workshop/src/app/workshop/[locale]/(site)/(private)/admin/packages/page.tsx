import { notFound } from 'next/navigation';

import { PackagesData } from '@daoyuan/workshop-administration/ui/data/PackagesData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parsePackageGovernancePageQuery } from '../_lib/package-governance-query';

export default function WorkshopPackageGovernancePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const query = parsePackageGovernancePageQuery((yield* portStep(() => searchParams)));
    if (!query) notFound();
    return <PackagesData query={query} />;
  }));
}
