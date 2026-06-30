import { notFound } from 'next/navigation';
import { normalizeVersionKey } from '../../config/versions';

export default async function VersionLayout({
  children,
  modal,
  params,
}: {
  children: React.ReactNode;
  modal?: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  if (!normalizeVersionKey(rawVersion)) notFound();

  return (
    <>
      {children}
      {modal}
    </>
  );
}
