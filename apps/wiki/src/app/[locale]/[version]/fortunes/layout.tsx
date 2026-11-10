import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { publishedVersionOfStaticRoute } from '@/platform/catalog';

export default async function FortuneLayout({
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
  const version = await publishedVersionOfStaticRoute(rawVersion);
  // The route's static params reject this version; its not-found page renders here.
  if (version === null) return children;

  return (
    <WikiRouteHeader version={version} section="fortune">
      {children}
    </WikiRouteHeader>
  );
}
