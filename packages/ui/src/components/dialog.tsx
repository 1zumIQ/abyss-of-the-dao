'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}

function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={cn('c-dialog__overlay', className)} {...props} />;
}

export type DialogContentProps = React.ComponentProps<typeof DialogPrimitive.Content> & {
  closeButtonClassName?: string;
  closeLabel?: string;
  onBackdropClick?: () => void;
  overlayClassName?: string;
  showCloseButton?: boolean;
};

/**
 * Keeps focus in an open dialog when the control holding it is disabled, such
 * as a Next button at the last image. A disabled control drops focus to the
 * page. Radix 1.1 returned it to the dialog, but since 1.3 it leaves focus there
 * while that control is still in the dialog, so the dialog's keyboard handlers
 * stop receiving keys. The dialog itself takes focus instead.
 */
function useFocusKeptFromDisabledControls(): React.RefCallback<HTMLDivElement> {
  return React.useCallback((content: HTMLDivElement | null) => {
    if (content === null) return undefined;
    const observer = new MutationObserver((mutations) => {
      const active = document.activeElement;
      const stranded = mutations.some(({ target }) => (
        target instanceof HTMLElement && target.matches(':disabled')
        && (active === target || active === document.body || active === null)
      ));
      if (stranded) content.focus({ preventScroll: true });
    });
    observer.observe(content, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => { observer.disconnect(); };
  }, []);
}

function DialogContent({
  children,
  className,
  closeButtonClassName,
  closeLabel,
  onBackdropClick,
  overlayClassName,
  ref,
  showCloseButton = true,
  ...props
}: DialogContentProps) {
  const t = useTranslations(uiMessages);
  const keepFocus = useFocusKeptFromDisabledControls();
  const contentRef = React.useCallback((content: HTMLDivElement | null) => {
    const release = keepFocus(content);
    if (typeof ref === 'function') {
      const releaseRef = ref(content);
      return () => {
        release?.();
        if (typeof releaseRef === 'function') releaseRef();
        else ref(null);
      };
    }
    if (ref) ref.current = content;
    return () => {
      release?.();
      if (ref) ref.current = null;
    };
  }, [keepFocus, ref]);
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} onPointerDown={onBackdropClick} />
      <DialogPrimitive.Content ref={contentRef} className={cn('c-dialog__content', className)} {...props}>
        {children}
        {showCloseButton ? (
          <DialogPrimitive.Close
            className={cn('c-dialog__close c-touch-target', closeButtonClassName)}
            aria-label={closeLabel ?? t('close')}
          >
            <X aria-hidden="true" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('c-dialog__title', className)} {...props} />;
}

function DialogDescription(props: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description {...props} />;
}

function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
};
