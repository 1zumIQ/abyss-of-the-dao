import type { ReactNode } from 'react';
import { requirePublishedVersion } from '@/platform/catalog';

/**
 * The version rule for every embed, and on published Datasets the request's
 * catalog and the version's manifest, before the embed renders.
 */
export default async function EmbedVersionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string }>;
}) {
  await requirePublishedVersion((await params).version);
  return children;
}
