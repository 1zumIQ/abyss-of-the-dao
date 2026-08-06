import type { ReactNode } from 'react';
import { EmbedThemeBootstrap } from '@/modules/catalog/modal/embed/ui';

export default function EmbedLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EmbedThemeBootstrap />
      {children}
    </>
  );
}
