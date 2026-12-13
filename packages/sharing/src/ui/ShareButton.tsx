'use client';
import { messages } from './messages';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';

import {
  useState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useTransition,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import * as Effect from 'effect/Effect';
import { Share2, X } from 'lucide-react';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { PortraitVariant } from '@daoyuan/content/character/domain';
import {
  useOptionalModalFrameOverlay,
  type ModalFrameOverlayRegistration,
} from '@daoyuan/modal/frame/overlay';
import { useSharingClient } from '@daoyuan/sharing/client';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { SHARE_MESSAGE_MAX_LENGTH } from '@daoyuan/sharing/domain';

export interface ShareButtonProps {
  characterName: string;
  fragment?: string;
  version: VersionKey;
  portrait?: PortraitVariant;
  triggerLabel?: string;
  triggerClassName?: string;
  triggerStyle?: CSSProperties;
  dialogTitle?: string;
  preserveSelection?: boolean;
  children?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  closeSignal?: number;
}

const FOCUSABLE_SELECTOR = 'button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keep Tab inside the share surface, which renders in a body portal. */
function containTab(event: KeyboardEvent<HTMLElement>): void {
  const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  if (!event.currentTarget.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

export function ShareButton({
  characterName,
  fragment,
  version,
  portrait,
  triggerLabel: providedTriggerLabel,
  triggerClassName = 'c-icon-button',
  triggerStyle,
  dialogTitle,
  preserveSelection = false,
  children,
  onOpenChange,
  closeSignal,
}: ShareButtonProps) {
  const t = useTranslations(messages);
  const triggerLabel = providedTriggerLabel ?? t('share');
  const { ButtonComponent: Button, createShare, formatLinkTitle, showToast } = useSharingClient();
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [shareFailed, setShareFailed] = useState(false);
  const [uncopiedLink, setUncopiedLink] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const previousCloseSignalRef = useRef(closeSignal);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wasOpenRef = useRef(false);
  const titleId = useId();
  const fragmentText = fragment?.trim();

  const setDialogOpen = (open: boolean) => {
    setIsOpen(open);
    setUncopiedLink(null);
    onOpenChange?.(open);
  };

  const createShareLinkText = () => Effect.gen(function* () {
    const trimmedMessage = message.trim();
    const trimmedFragment = fragmentText;
    const result = yield* portStep(() => createShare({
      name: characterName,
      version,
      ...(trimmedFragment ? {} : { rev: 1 }),
      ...(portrait ? { portrait } : {}),
      ...(trimmedMessage ? { message: trimmedMessage } : {}),
      ...(trimmedFragment ? { rev: 2, fragment: trimmedFragment } : {}),
    }));

    if (!result.url) {
      return yield* Effect.fail(new Error("Failed to create share link"));
    }

    const linkTitle = formatLinkTitle(
      trimmedFragment ? t('characterLoreExcerpt', { p0: characterName }) : characterName,
    );
    return `[${linkTitle}](${result.url})`;
  });

  const handleShare = () => {
    setShareFailed(false);
    startTransition(() => runPromise(Effect.gen(function* () {
      let linkText = uncopiedLink;
      if (linkText === null) {
        // The App's share action records its own failure where it runs; here
        // the person only needs to see that no link was made and try again.
        linkText = yield* createShareLinkText().pipe(
          Effect.catchDefect(Effect.fail),
          Effect.catch(() => Effect.succeed(null)),
        );
        if (linkText === null) {
          setShareFailed(true);
          return;
        }
      }
      const created = linkText;

      const copied = yield* portStep(() => writeClipboardText(created, { operation: 'copy-share-link' }));
      if (!copied.ok) {
        // The share exists: keep its link reachable, and retry copying it rather than creating another.
        setUncopiedLink(linkText);
        return;
      }
      showToast({
        message: <LocalizedMessage message={selectMessage(messages, 'shareLinkCopied')} />,
        tone: 'success',
      });
      setDialogOpen(false);
    })));
  };

  useEffect(() => {
    if (isOpen) {
      // Prevent background scrolling when dialog is open
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }
  }, [isOpen]);

  // The surface owns focus while open and hands it back to its trigger. Sharing a
  // selected passage focuses the dialog itself, so the passage stays selected.
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      (fragmentText ? dialogRef.current : textareaRef.current)?.focus({ preventScroll: true });
    } else if (!isOpen && wasOpenRef.current) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    wasOpenRef.current = isOpen;
  }, [fragmentText, isOpen]);

  // Inside a ModalFrame, the surface is the frame's active overlay: Tab stays
  // here and Escape closes only Share, keeping the parent detail open.
  const overlay = useMemo<ModalFrameOverlayRegistration | null>(() => (
    isOpen
      ? {
          getElement: () => dialogRef.current,
          onEscape: () => {
            setIsOpen(false);
            setUncopiedLink(null);
            onOpenChange?.(false);
          },
        }
      : null
  ), [isOpen, onOpenChange]);
  useOptionalModalFrameOverlay(overlay);

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setDialogOpen(false);
    } else if (event.key === 'Tab') {
      containTab(event);
    }
  };

  useEffect(() => {
    if (Object.is(previousCloseSignalRef.current, closeSignal)) return;
    previousCloseSignalRef.current = closeSignal;
    setIsOpen(false);
    setUncopiedLink(null);
    onOpenChange?.(false);
  }, [closeSignal, onOpenChange]);

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        className={triggerClassName}
        style={triggerStyle}
        aria-label={triggerLabel}
        title={triggerLabel}
        onMouseDown={(e) => {
          if (!preserveSelection) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          setDialogOpen(true);
        }}
      >
        {children ?? <Share2 aria-hidden="true" className="size-5" />}
      </Button>

      {isOpen && createPortal(
        <div className="l-modal-backdrop c-share-dialog-backdrop" onMouseDown={() => setDialogOpen(false)}>
          <div
            ref={dialogRef}
            className="c-share-dialog"
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onMouseDown={e => e.stopPropagation()}
            onKeyDown={handleDialogKeyDown}
          >
            <div className="c-share-dialog__header">
              <h3 id={titleId}>{dialogTitle ?? t('shareCharacter', { p0: characterName })}</h3>
              <Button type="button" variant="ghost" size="icon" className="c-icon-button c-share-dialog__close-btn" aria-label={t('closeShareDialog')} onClick={() => setDialogOpen(false)}>
                <X aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <div className="c-share-dialog__body">
              {fragmentText ? (
                <div
                  className="c-share-dialog__fragment-preview c-scroll-region"
                  aria-label={t('selectedLoreExcerpt')}
                >
                  {fragmentText}
                </div>
              ) : null}
              <div className="c-share-dialog__textarea-container">
                <textarea
                  ref={textareaRef}
                  className="c-share-dialog__textarea"
                  placeholder={t('optionalShareMessage')}
                  value={message}
                  maxLength={SHARE_MESSAGE_MAX_LENGTH}
                  // A pending share and the link it may leave for manual copying belong to the
                  // message it was created from, so that message holds until the attempt ends.
                  readOnly={isPending}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    // An edited message needs a new share; the uncopied link no longer matches it.
                    setUncopiedLink(null);
                  }}
                />
                <div className="c-share-dialog__char-count">
                  {message.length}/{SHARE_MESSAGE_MAX_LENGTH}
                </div>
              </div>
              {shareFailed ? <p className="c-share-dialog__error">{t('shareCreationFailedRetry')}</p> : null}
              {uncopiedLink !== null ? (
                <>
                  <p className="c-share-dialog__error" role="status">{t('shareLinkCopyFailed')}</p>
                  <textarea
                    className="c-share-dialog__textarea"
                    aria-label={t('shareLink')}
                    readOnly
                    value={uncopiedLink}
                    onFocus={(e) => { e.currentTarget.select(); }}
                  />
                </>
              ) : null}
              <button className="c-share-dialog__discord-btn" onClick={handleShare} aria-label={t('shareToDiscord')} disabled={isPending} aria-busy={isPending}>
                <svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
                  <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
                </svg>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
