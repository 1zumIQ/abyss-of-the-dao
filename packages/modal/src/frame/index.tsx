'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';

import { useBackdropDismiss } from './backdrop-dismiss';
import { shouldDeferModalEscapeToOverlay } from '@daoyuan/modal/escape';
import { observeModalLayout } from '@daoyuan/modal/layout';
import {
  ModalFrameOverlayContext,
  type ModalFrameOverlayContextValue,
  type ModalFrameOverlayRegistration,
} from './overlay';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  useModalPageScrollLock,
  type DeferredModalCleanup,
} from './page-scroll-lock';

export { primeModalPageScrollLock, useModalPageScrollLock } from './page-scroll-lock';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Shared stateless chrome for close and app-owned modal actions. */
export const MODAL_FRAME_ACTION_CLASS_NAME = 'c-modal-frame__action';

type OverlayRegistration = ModalFrameOverlayRegistration;

export type ModalFrameProps = {
  ariaLabel: string;
  children: ReactNode;
  onRequestClose(): void;
  controls?: ReactNode;
  beforeContent?: ReactNode;
  outsideDialog?: ReactNode;
  dialogAriaOwns?: string;
  closeLabel?: string;
  /** The close button's tooltip; none when unset. */
  closeTitle?: string;
  closeIcon?: ReactNode;
  backdropClassName?: string;
  wrapperClassName?: string;
  dialogClassName?: string;
  controlsClassName?: string;
  closeButtonClassName?: string;
  dialogStyle?: CSSProperties;
  dialogTabIndex?: number;
  ariaBusy?: boolean;
  focusEnabled?: boolean;
  dialogRef?: Ref<HTMLElement>;
  scopeRef?: Ref<HTMLDivElement>;
  closeButtonRef?: Ref<HTMLButtonElement>;
  overlay?: ModalFrameOverlayRegistration | null;
};

const FrameSlot = createContext<{
  wrapper: RefObject<HTMLDivElement | null>;
  dismiss: RefObject<(() => void) | null>;
} | null>(null);

/** Keep one backdrop, scroll lock and sizing wrapper through a route's loading
 * and ready states. The mounted dialog takes over dismissal from the loader. */
export function ModalFrameSlot({
  children, onDismiss, wrapperClassName,
}: Pick<ModalFrameEnvelopeProps, 'children' | 'onDismiss' | 'wrapperClassName'>) {
  const wrapper = useRef<HTMLDivElement>(null);
  const dismiss = useRef<(() => void) | null>(null);
  const slot = useRef({ wrapper, dismiss }).current;
  useModalPageScrollLock();
  return (
    <ModalFrameEnvelope
      backdropClassName="c-modal-frame__backdrop--slot"
      wrapperClassName={wrapperClassName}
      wrapperRef={wrapper}
      onDismiss={() => (dismiss.current ?? onDismiss)?.()}
    >
      <FrameSlot.Provider value={slot}>{children}</FrameSlot.Provider>
    </ModalFrameEnvelope>
  );
}

export function ModalFrame({
  ariaLabel,
  children,
  onRequestClose,
  controls,
  beforeContent,
  outsideDialog,
  dialogAriaOwns,
  closeLabel,
  closeTitle,
  closeIcon,
  backdropClassName,
  wrapperClassName,
  dialogClassName,
  controlsClassName,
  closeButtonClassName,
  dialogStyle,
  dialogTabIndex = 0,
  ariaBusy,
  focusEnabled = true,
  dialogRef: externalDialogRef,
  scopeRef: externalScopeRef,
  closeButtonRef: externalCloseButtonRef,
  overlay,
}: ModalFrameProps) {
  const t = useTranslations(modalMessages);
  const slot = useContext(FrameSlot);
  const localScope = useRef<HTMLDivElement>(null);
  const scopeRef = slot?.wrapper ?? localScope;
  // A slotted dialog joins the existing entrance. After the window the
  // negative delay puts it past the end of every entrance animation.
  const [offset] = useState(() => slot ? entranceOffset() ?? MODAL_ENTRANCE_WINDOW_MS : 0);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Overlays stack: the most recently registered one owns focus and Escape.
  const overlaysRef = useRef<OverlayRegistration[]>([]);
  const externalOverlayRef = useRef<OverlayRegistration | null>(overlay ?? null);
  const onRequestCloseRef = useRef(onRequestClose);
  externalOverlayRef.current = overlay ?? null;

  useEffect(() => {
    onRequestCloseRef.current = onRequestClose;
  });

  const registerOverlay = useCallback((registration: OverlayRegistration) => {
    overlaysRef.current = [...overlaysRef.current, registration];
    return () => {
      overlaysRef.current = overlaysRef.current.filter((entry) => entry !== registration);
    };
  }, []);
  const getOverlay = useCallback(
    () => overlaysRef.current.at(-1) ?? externalOverlayRef.current,
    [],
  );
  const requestClose = useCallback(() => onRequestCloseRef.current(), []);

  useLayoutEffect(() => {
    if (!slot) return;
    slot.dismiss.current = requestClose;
    assignRefs(slot.wrapper.current, externalScopeRef);
    return () => {
      slot.dismiss.current = null;
      assignRefs(null, externalScopeRef);
    };
  }, [externalScopeRef, requestClose, slot]);

  useModalFrameFocusContainment({
    scopeRef,
    ownsScrollLock: !slot,
    dialogRef,
    closeButtonRef,
    enabled: focusEnabled,
    getOverlay,
    onRequestClose: requestClose,
  });

  const overlayContext = useRef<ModalFrameOverlayContextValue>({ registerOverlay }).current;

  const content = (
    <ModalFrameOverlayContext.Provider value={overlayContext}>
      <FrameSlot.Provider value={null}>
        <section
          ref={(element) => assignRefs(element, dialogRef, externalDialogRef)}
          className={joinClassNames('c-modal-frame__dialog', dialogClassName)}
          style={offset ? { ...dialogStyle, '--modal-entrance-offset': `-${offset}ms` } as CSSProperties : dialogStyle}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-busy={ariaBusy}
          aria-owns={dialogAriaOwns}
          tabIndex={dialogTabIndex}
        >
          <div className={joinClassNames('c-modal-frame__controls', controlsClassName)}>
            {controls}
            <button
              ref={(element) => assignRefs(element, closeButtonRef, externalCloseButtonRef)}
              type="button"
              className={joinClassNames(
                MODAL_FRAME_ACTION_CLASS_NAME,
                'c-modal-frame__close',
                closeButtonClassName,
              )}
              aria-label={closeLabel ?? t('closeDetails')}
              title={closeTitle}
              onClick={onRequestClose}
            >
              {closeIcon ?? <CloseIcon />}
            </button>
          </div>
          {beforeContent}
          {children}
        </section>
        {outsideDialog}
      </FrameSlot.Provider>
    </ModalFrameOverlayContext.Provider>
  );
  if (slot) return content;
  return (
    <ModalFrameEnvelope
      onDismiss={onRequestClose}
      backdropClassName={backdropClassName}
      wrapperClassName={wrapperClassName}
      wrapperRef={(element) => assignRefs(element, scopeRef, externalScopeRef)}
    >
      {content}
    </ModalFrameEnvelope>
  );
}

/** A loading surface or embed holds the page in place but manages focus outside ModalFrame. */
export function useModalSurface(onClose: () => void): void {
  useModalPageScrollLock();
  const close = useEffectEvent(onClose);
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || shouldDeferModalEscapeToOverlay(event)) return;
      event.preventDefault();
      close();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}

export type ModalFrameEnvelopeProps = {
  /** The dialog, then whatever sits beside it inside the wrapper. */
  children: ReactNode;
  /** Called for a press that starts and ends on the backdrop; none makes the backdrop inert. */
  onDismiss?: () => void;
  backdropClassName?: string;
  wrapperClassName?: string;
  wrapperRef?: Ref<HTMLDivElement>;
};

/**
 * The frame's backdrop and wrapper, which carry its geometry: the block
 * padding and the available block size every dialog layout is computed
 * from. `ModalFrame` renders its dialog in it, and so does a surface that is
 * not a frame yet, as a loading state shown before its modal mounts: one
 * envelope keeps the two the same size.
 */
export function ModalFrameEnvelope({
  children,
  onDismiss,
  backdropClassName,
  wrapperClassName,
  wrapperRef,
}: ModalFrameEnvelopeProps) {
  const backdropHandlers = useBackdropDismiss(onDismiss);
  const entranceOffset = useModalEntrance();
  return (
    <div
      className={joinClassNames(
        'c-modal-frame__backdrop l-modal-backdrop l-modal-backdrop--layered',
        backdropClassName,
      )}
      role="presentation"
      data-entering={entranceOffset === null ? undefined : ''}
      style={entranceOffset ? { '--modal-entrance-offset': `-${entranceOffset}ms` } as CSSProperties : undefined}
      {...backdropHandlers}
    >
      <div className="c-modal-frame__backdrop-surface l-modal-backdrop__surface" aria-hidden="true" />
      <div ref={wrapperRef} className={joinClassNames('c-modal-frame__wrapper l-modal-wrapper', wrapperClassName)}>
        {children}
      </div>
    </div>
  );
}

/*
 * A modal session lasts from the first envelope that mounts until the last one unmounts and a frame passes
 * without another. A replacement envelope or a new dialog in the same slot continues the entrance
 * from the session's start using a negative `--modal-entrance-offset`.
 */
const MODAL_ENTRANCE_WINDOW_MS = 1000;
let mountedEnvelopes = 0;
let modalSessionStartedAt: number | null = null;
let sessionEndFrame = 0;

function entranceOffset(): number | null {
  if (modalSessionStartedAt === null) return 0;
  const elapsed = performance.now() - modalSessionStartedAt;
  return elapsed < MODAL_ENTRANCE_WINDOW_MS ? Math.round(elapsed) : null;
}

function useModalEntrance(): number | null {
  const [offset] = useState(entranceOffset);
  useLayoutEffect(() => {
    mountedEnvelopes += 1;
    modalSessionStartedAt ??= performance.now();
    if (sessionEndFrame) cancelAnimationFrame(sessionEndFrame);
    sessionEndFrame = 0;
    return () => {
      mountedEnvelopes -= 1;
      if (mountedEnvelopes > 0) return;
      sessionEndFrame = requestAnimationFrame(() => {
        sessionEndFrame = 0;
        if (mountedEnvelopes === 0) modalSessionStartedAt = null;
      });
    };
  }, []);
  return offset;
}

function joinClassNames(...values: Array<string | undefined>): string {
  return values.filter(Boolean).join(' ');
}

function assignRefs<T>(value: T | null, ...refs: Array<Ref<T> | undefined>): void {
  for (const ref of refs) {
    if (typeof ref === 'function') {
      ref(value);
    } else if (ref) {
      ref.current = value;
    }
  }
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
    </svg>
  );
}

function focusWithoutPageScroll(element: HTMLElement | null): void {
  if (!element) return;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  for (let node: Node | null = element; node; node = composedParent(node)) {
    if (node instanceof Element && node.matches('[aria-hidden="true"], [inert]')) return true;
  }
  return false;
}

/** Tab order candidates in document order, including open shadow roots such as term cards. */
function tabbableElements(scope: Element): HTMLElement[] {
  const result: HTMLElement[] = [];
  const visit = (root: Element | ShadowRoot) => {
    for (const element of Array.from(root.children)) {
      if (element instanceof HTMLElement && element.matches(FOCUSABLE_SELECTOR)) result.push(element);
      if (element.shadowRoot) visit(element.shadowRoot);
      visit(element);
    }
  };
  if (scope.shadowRoot) visit(scope.shadowRoot);
  visit(scope);
  return result;
}

function deepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

function composedParent(node: Node): Node | null {
  return node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;
}

function composedContains(scope: Element | null, node: Node): boolean {
  for (let current: Node | null = node; current; current = composedParent(current)) {
    if (current === scope) return true;
  }
  return false;
}

function useModalFrameFocusContainment({
  ownsScrollLock,
  scopeRef,
  dialogRef,
  closeButtonRef,
  enabled,
  getOverlay,
  onRequestClose,
}: {
  ownsScrollLock: boolean;
  scopeRef: RefObject<HTMLDivElement | null>;
  dialogRef: RefObject<HTMLElement | null>;
  closeButtonRef: RefObject<HTMLButtonElement | null>;
  enabled: boolean;
  getOverlay(): OverlayRegistration | null;
  onRequestClose(): void;
}): void {
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;

    const priorFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const releaseScrollLock = lockModalPageScrollWithReplayGuard(cleanupRef, ownsScrollLock);
    // Focusing a newly inserted button forces layout. Let the browser size
    // the dialog first, and leave any intervening focus choice alone.
    const dialog = dialogRef.current;
    const stopFocus = dialog && observeModalLayout(dialog, () => {
      if (document.activeElement === priorFocus || document.activeElement === document.body) {
        focusWithoutPageScroll(closeButtonRef.current);
      }
    }, { once: true });

    function activeScope(): HTMLElement | null {
      return getOverlay()?.getElement() ?? scopeRef.current;
    }

    function isFocusable(element: HTMLElement): boolean {
      return element.tabIndex >= 0 && element !== dialogRef.current && !isHiddenFromModalFocus(element);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        if (shouldDeferModalEscapeToOverlay(event)) return;
        event.preventDefault();
        const overlay = getOverlay();
        if (overlay) {
          overlay.onEscape();
        } else {
          onRequestClose();
        }
        return;
      }

      // An overlay that moved focus itself has already claimed this Tab.
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const scope = activeScope();
      if (!scope) return;
      // Only the ends wrap. Avoid walking every portrait button's ancestors on each Tab.
      const candidates = tabbableElements(scope);
      const first = candidates.find(isFocusable);
      const last = candidates.reverse().find(isFocusable);
      if (!first || !last) return;

      const activeElement = deepActiveElement(document);
      if (!activeElement || !composedContains(scope, activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      stopFocus?.();
      document.removeEventListener('keydown', handleKeyDown);
      deferModalCleanup(
        cleanupRef,
        releaseScrollLock,
        () => focusWithoutPageScroll(priorFocus),
      );
    };
  }, [closeButtonRef, dialogRef, enabled, getOverlay, onRequestClose, ownsScrollLock, scopeRef]);
}
