import type { ReactNode } from 'react';
import { publishedVersionOfStaticRoute } from '@/platform/catalog';

/**
 * Above the Gallery's loading boundary: the version rule, and on published
 * Datasets the request's catalog and the version's manifest, so unusable
 * bytes fail the response status instead of a streamed shell. A version the
 * route's static params reject renders its not-found page through here.
 */
export default async function GalleryVersionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string }>;
}) {
  await publishedVersionOfStaticRoute((await params).version);
  return children;
}
