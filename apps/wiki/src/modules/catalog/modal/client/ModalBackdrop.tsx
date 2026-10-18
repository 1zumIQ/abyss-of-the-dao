'use client';

import type { ReactNode } from 'react';
import { useBackdropDismiss } from './useBackdropDismiss';

type ModalBackdropProps = {
  children: ReactNode;
  onDismiss?: () => void;
};

export function ModalBackdrop({ children, onDismiss }: ModalBackdropProps) {
  const backdropDismissHandlers = useBackdropDismiss(onDismiss);

  return (
    <div className="l-modal-backdrop" role="presentation" {...backdropDismissHandlers}>
      {children}
    </div>
  );
}
