import { notFound } from 'next/navigation';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';

export default async function FortuneLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <WikiRouteHeader version={version} section="fortune">
      {children}
    </WikiRouteHeader>
  );
}
