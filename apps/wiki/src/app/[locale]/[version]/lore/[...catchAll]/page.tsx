import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type VersionLoreCatchAllPageParams = {
  version: string;
  catchAll: string[];
};

export default function VersionLoreCatchAllPage({
  params,
}: {
  params: Promise<VersionLoreCatchAllPageParams>;
}) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion, catchAll } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    if (catchAll.length < 2) notFound();

    const [rawCategory, ...entrySegments] = catchAll;
    const rawEntry = entrySegments.join('/');
    const data = yield* portStep(() => wikiCatalog.getLoreEntryData(version, rawCategory, rawEntry));
    if (!data) notFound();

    redirect(loreEntryPath(version, data.entry));
  }));
}
