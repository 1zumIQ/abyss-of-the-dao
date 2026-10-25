'use client';

import { createContext, useContext, useEffect } from 'react';

/**
 * A focus/Escape scope rendered above a ModalFrame but outside its DOM, such
 * as a term card or share surface mounted in a body portal. While registered,
 * the frame confines Tab to the overlay and routes Escape to it.
 */
export type ModalFrameOverlayRegistration = {
  getElement(): HTMLElement | null;
  onEscape(): void;
};

export type ModalFrameOverlayContextValue = {
  registerOverlay(registration: ModalFrameOverlayRegistration): () => void;
};

export const ModalFrameOverlayContext = createContext<ModalFrameOverlayContextValue | null>(null);

/** Register an overlay with the enclosing ModalFrame, which must exist. */
export function useModalFrameOverlay(
  registration: ModalFrameOverlayRegistration | null,
): void {
  const context = useContext(ModalFrameOverlayContext);
  if (registration && !context) {
    throw new Error('Modal overlays must be rendered inside ModalFrame.');
  }
  useOverlayRegistration(context, registration);
}

/**
 * Register an overlay with the enclosing ModalFrame when there is one.
 * Components that also render outside modals own their keyboard behavior and
 * use this so a parent frame neither reclaims their focus nor closes on Escape.
 */
export function useOptionalModalFrameOverlay(
  registration: ModalFrameOverlayRegistration | null,
): void {
  useOverlayRegistration(useContext(ModalFrameOverlayContext), registration);
}

/**
 * The enclosing ModalFrame's overlay registrar, or null outside a frame. For
 * overlays opened imperatively, where render-driven registration would
 * re-render their owner.
 */
export function useOptionalModalFrameOverlayRegistrar(): ModalFrameOverlayContextValue['registerOverlay'] | null {
  return useContext(ModalFrameOverlayContext)?.registerOverlay ?? null;
}

function useOverlayRegistration(
  context: ModalFrameOverlayContextValue | null,
  registration: ModalFrameOverlayRegistration | null,
): void {
  useEffect(() => {
    if (!registration || !context) return undefined;
    return context.registerOverlay(registration);
  }, [context, registration]);
}
