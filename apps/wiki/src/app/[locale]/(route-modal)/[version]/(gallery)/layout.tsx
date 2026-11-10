import type { ReactNode } from 'react';
import { requirePublishedVersion } from '@/platform/catalog';

/**
 * Above the Gallery's loading boundary: the version rule, and on published
 * Datasets the request's catalog and the version's manifest, so unusable
 * bytes fail the response status instead of a streamed shell.
 */
export default async function GalleryVersionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string }>;
}) {
  await requirePublishedVersion((await params).version);
  return children;
}
