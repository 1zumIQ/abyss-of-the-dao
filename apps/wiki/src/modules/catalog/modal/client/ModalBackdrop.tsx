'use client';

import type { MouseEvent, ReactNode } from 'react';

type ModalBackdropProps = {
  children: ReactNode;
  onDismiss?: () => void;
};

export function ModalBackdrop({ children, onDismiss }: ModalBackdropProps) {
  const dismissFromBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    onDismiss?.();
  };

  return (
    <div className="l-modal-backdrop" role="presentation" onClick={dismissFromBackdrop}>
      {children}
    </div>
  );
}
