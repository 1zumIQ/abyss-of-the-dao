import { notFound } from 'next/navigation';
import { wikiAuthoringUuidSchema } from '@daoyuan/workshop-administration/domain';
import { WikiEntryEditorData } from '@daoyuan/workshop-administration/ui/wiki/WikiEntryEditorData';

export default async function WorkshopWikiEntryEditorPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ entryId: string }>> }>) {
  const entryId = wikiAuthoringUuidSchema.safeParse((await params).entryId);
  if (!entryId.success) notFound();
  return <WikiEntryEditorData entryId={entryId.data} />;
}
