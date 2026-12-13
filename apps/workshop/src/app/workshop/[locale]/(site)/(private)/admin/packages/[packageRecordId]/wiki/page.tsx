import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@daoyuan/workshop-governance/moderation/domain';
import { PackageWikiEntriesData } from '@daoyuan/workshop-administration/ui/wiki/PackageWikiEntriesData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parsePackageWikiPageQuery } from '../../../_lib/package-wiki-query';

export default function WorkshopPackageWikiEntriesPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const [{ packageRecordId: rawPackageRecordId }, rawQuery] = yield* Effect.all([portStep(() => params), portStep(() => searchParams)], { concurrency: 'unbounded' });
    const packageRecordId = workshopModerationPackageRecordIdSchema.safeParse(rawPackageRecordId);
    const query = parsePackageWikiPageQuery(rawQuery);
    if (!packageRecordId.success || !query) notFound();
    return <PackageWikiEntriesData packageRecordId={packageRecordId.data} query={query} />;
  }));
}
