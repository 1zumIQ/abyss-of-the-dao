import { notFound } from 'next/navigation';
import { wikiAuthoringUuidSchema } from '@daoyuan/workshop-administration/domain';
import { WikiEntryEditorData } from '@daoyuan/workshop-administration/ui/wiki/WikiEntryEditorData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export default function WorkshopWikiEntryEditorPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ entryId: string }>> }>) {
  return runPromise(Effect.gen(function* () {
    const entryId = wikiAuthoringUuidSchema.safeParse((yield* portStep(() => params)).entryId);
    if (!entryId.success) notFound();
    return <WikiEntryEditorData entryId={entryId.data} />;
  }));
}
