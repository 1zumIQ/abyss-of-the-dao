import type { ReactNode } from 'react';
import { EmbedThemeBootstrap } from '@/features/modal/embed/EmbedThemeBootstrap';

export default function EmbedLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EmbedThemeBootstrap />
      {children}
    </>
  );
}
