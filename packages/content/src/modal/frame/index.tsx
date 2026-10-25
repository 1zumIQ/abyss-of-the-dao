'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/content/modal/messages';

import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';

import { shouldDeferModalEscapeToOverlay } from '@daoyuan/content/terms/popover';
import {
  ModalFrameOverlayContext,
  type ModalFrameOverlayContextValue,
  type ModalFrameOverlayRegistration,
} from './overlay';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './page-scroll-lock';

export {
  deferModalCleanup,
  lockModalPageScroll,
  lockModalPageScrollWithReplayGuard,
  primeModalPageScrollLock,
  type DeferredModalCleanup,
} from './page-scroll-lock';

export { useModalFrameOverlay, type ModalFrameOverlayRegistration } from './overlay';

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

export function ModalFrame({
  ariaLabel,
  children,
  onRequestClose,
  controls,
  beforeContent,
  outsideDialog,
  dialogAriaOwns,
  closeLabel,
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
  const scopeRef = useRef<HTMLDivElement>(null);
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

  useModalFrameFocusContainment({
    scopeRef,
    dialogRef,
    closeButtonRef,
    enabled: focusEnabled,
    getOverlay,
    onRequestClose: requestClose,
  });

  const backdropHandlers = useBackdropDismiss(onRequestClose);
  const overlayContext = useRef<ModalFrameOverlayContextValue>({ registerOverlay }).current;

  return (
    <ModalFrameOverlayContext.Provider value={overlayContext}>
      <div
        className={joinClassNames(
          'c-modal-frame__backdrop l-modal-backdrop l-modal-backdrop--layered',
          backdropClassName,
        )}
        role="presentation"
        {...backdropHandlers}
      >
        <div className="c-modal-frame__backdrop-surface l-modal-backdrop__surface" aria-hidden="true" />
        <div
          ref={(element) => assignRefs(element, scopeRef, externalScopeRef)}
          className={joinClassNames('c-modal-frame__wrapper l-modal-wrapper', wrapperClassName)}
        >
          <section
            ref={(element) => assignRefs(element, dialogRef, externalDialogRef)}
            className={joinClassNames('c-modal-frame__dialog', dialogClassName)}
            style={dialogStyle}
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
                onClick={onRequestClose}
              >
                {closeIcon ?? <CloseIcon />}
              </button>
            </div>
            {beforeContent}
            {children}
          </section>
          {outsideDialog}
        </div>
      </div>
    </ModalFrameOverlayContext.Provider>
  );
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

function useBackdropDismiss(onDismiss: () => void) {
  const pressStartedOnBackdropRef = useRef(false);
  const pressEndedOnBackdropRef = useRef(false);

  return {
    onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
      pressStartedOnBackdropRef.current = event.target === event.currentTarget;
      pressEndedOnBackdropRef.current = false;
    },
    onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
      pressEndedOnBackdropRef.current = event.target === event.currentTarget;
    },
    onPointerCancel() {
      pressStartedOnBackdropRef.current = false;
      pressEndedOnBackdropRef.current = false;
    },
    onClick(event: ReactMouseEvent<HTMLDivElement>) {
      const isBackdropTarget = event.target === event.currentTarget;
      const shouldDismiss = pressStartedOnBackdropRef.current
        && pressEndedOnBackdropRef.current
        && isBackdropTarget;
      pressStartedOnBackdropRef.current = false;
      pressEndedOnBackdropRef.current = false;
      event.stopPropagation();
      if (isBackdropTarget) event.preventDefault();
      if (shouldDismiss) onDismiss();
    },
  };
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
  scopeRef,
  dialogRef,
  closeButtonRef,
  enabled,
  getOverlay,
  onRequestClose,
}: {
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
    const releaseScrollLock = lockModalPageScrollWithReplayGuard(cleanupRef);
    focusWithoutPageScroll(closeButtonRef.current);

    function activeScope(): HTMLElement | null {
      return getOverlay()?.getElement() ?? scopeRef.current;
    }

    function focusableElements(): HTMLElement[] {
      const scope = activeScope();
      if (!scope) return [];
      return tabbableElements(scope)
        .filter((element) => (
          element.tabIndex >= 0
          && element !== dialogRef.current
          && !isHiddenFromModalFocus(element)
        ));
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
      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;

      const activeElement = deepActiveElement(document);
      if (!activeElement || !composedContains(activeScope(), activeElement)) {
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
      document.removeEventListener('keydown', handleKeyDown);
      deferModalCleanup(
        cleanupRef,
        releaseScrollLock,
        () => focusWithoutPageScroll(priorFocus),
      );
    };
  }, [closeButtonRef, dialogRef, enabled, getOverlay, onRequestClose, scopeRef]);
}
