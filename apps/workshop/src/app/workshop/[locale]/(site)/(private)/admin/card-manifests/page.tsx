import { notFound } from 'next/navigation';

import { CardManifestData } from '@daoyuan/workshop-administration/ui/data/CardManifestData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { parseCardManifestCoreVersion } from '@/app/workshop/_lib/governance-query';

export default function CardManifestAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return runPromise(Effect.gen(function* () {
    const coreVersion = parseCardManifestCoreVersion((yield* portStep(() => searchParams)));
    if (coreVersion === null) notFound();
    return <CardManifestData coreVersion={coreVersion} />;
  }));
}
