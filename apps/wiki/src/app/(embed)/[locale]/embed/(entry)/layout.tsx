import type { ReactNode } from 'react';
import '../../../../entry.css';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';

/** The state an entry's Modal reads; the other embeds show no Modal. */
export default function EntryEmbedLayout({ children }: { children: ReactNode }) {
  return (
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>{children}</RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>
  );
}
