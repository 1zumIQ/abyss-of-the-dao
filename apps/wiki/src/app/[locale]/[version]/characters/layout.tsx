import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { requirePublishedVersion } from '@/platform/catalog';

export default async function CharacterRoutesLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  // Above every Suspense boundary of the segment: the version rule, and on
  // published Datasets the request's catalog and the version's manifest, so
  // unusable bytes fail the response status instead of a streamed shell.
  const version = await requirePublishedVersion(rawVersion);

  return (
    <>
      <WikiRouteHeader version={version} section="character" />
      {children}
    </>
  );
}
