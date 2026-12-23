import type { ReactNode } from 'react';

import '@daoyuan/release-presentation/ui/workshop-modal.css';

import { WORKSHOP_UNLISTED_METADATA } from '@/app/workshop/_lib/workshop-metadata';

export const metadata = WORKSHOP_UNLISTED_METADATA;

export default function WorkshopEmbedRouteGroupLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
