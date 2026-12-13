import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@daoyuan/workshop-governance/moderation/domain';
import { PackageReleasesData } from '@daoyuan/workshop-administration/ui/data/PackageReleasesData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  parsePackageReleaseGovernancePageQuery,
} from '../../_lib/package-release-governance-query';

export default function WorkshopPackageReleaseGovernancePage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const [{ packageRecordId: rawPackageRecordId }, rawQuery] = yield* Effect.all([portStep(() => params), portStep(() => searchParams)], { concurrency: 'unbounded' });
    const packageRecordId = workshopModerationPackageRecordIdSchema.safeParse(
      rawPackageRecordId,
    );
    const query = parsePackageReleaseGovernancePageQuery(rawQuery);
    if (!packageRecordId.success || !query) notFound();
    return (
      <PackageReleasesData
        packageRecordId={packageRecordId.data}
        query={query}
      />
    );
  }));
}
