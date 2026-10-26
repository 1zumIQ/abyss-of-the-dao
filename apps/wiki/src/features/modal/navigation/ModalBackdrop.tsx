'use client';

import type { ReactNode } from 'react';
import { useBackdropDismiss } from '@daoyuan/modal/frame/backdrop-dismiss';

type ModalBackdropProps = {
  children: ReactNode;
  onDismiss?: () => void;
};

export function ModalBackdrop({ children, onDismiss }: ModalBackdropProps) {
  const backdropDismissHandlers = useBackdropDismiss(onDismiss);

  return (
    <div
      className="l-modal-backdrop l-modal-backdrop--layered"
      role="presentation"
      {...backdropDismissHandlers}
    >
      <div className="l-modal-backdrop__surface" aria-hidden="true" />
      {children}
    </div>
  );
}
