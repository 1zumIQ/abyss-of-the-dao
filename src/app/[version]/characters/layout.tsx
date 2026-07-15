import { notFound } from 'next/navigation';
import { WikiRouteHeader } from '../../../components/WikiRouteHeader';
import { normalizeVersionKey } from '@/modules/catalog/versioning';

export default async function CharacterRoutesLayout({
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
    <>
      <WikiRouteHeader version={version} section="character" />
      {children}
    </>
  );
}
