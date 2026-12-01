import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { EmbedThemeBootstrap } from '@/features/modal/embed/EmbedThemeBootstrap';

// Embeds render inside host pages; search results name the canonical page.
export const metadata: Metadata = { robots: { index: false } };

export default function EmbedLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EmbedThemeBootstrap />
      {children}
    </>
  );
}
