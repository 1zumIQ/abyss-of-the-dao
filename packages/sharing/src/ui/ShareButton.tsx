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
import { Link as LinkIcon, Share2, X } from 'lucide-react';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { PortraitVariant } from '@daoyuan/content/character/domain';
import {
  useOptionalModalFrameOverlay,
  type ModalFrameOverlayRegistration,
} from '@daoyuan/modal/frame/overlay';
import { lockModalPageScroll } from '@daoyuan/modal/frame/page-scroll-lock';
import { useSharingClient } from '@daoyuan/sharing/client';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { normalizeShareFragment, SHARE_MESSAGE_MAX_LENGTH } from '@daoyuan/sharing/domain';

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
  const { createShare, formatLinkTitle, reportFailure, showToast } = useSharingClient();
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
  // The preview shows exactly the text the share will store.
  const fragmentText = normalizeShareFragment(fragment);

  const setDialogOpen = (open: boolean) => {
    setIsOpen(open);
    setUncopiedLink(null);
    onOpenChange?.(open);
  };

  const createShareLinkText = () => Effect.gen(function* () {
    const trimmedMessage = message.trim();
    const result = yield* portStep(() => createShare({
      name: characterName,
      version,
      ...(portrait ? { portrait } : {}),
      ...(trimmedMessage ? { message: trimmedMessage } : {}),
      ...(fragmentText ? { fragment: fragmentText } : {}),
    }));

    if (!result.url) {
      return yield* Effect.fail(new Error("Failed to create share link"));
    }

    const linkTitle = formatLinkTitle(
      fragmentText ? t('characterLoreExcerpt', { p0: characterName }) : characterName,
    );
    return `[${linkTitle}](${result.url})`;
  });

  const handleShare = () => {
    setShareFailed(false);
    startTransition(() => runPromise(Effect.gen(function* () {
      let linkText = uncopiedLink;
      if (linkText === null) {
        // The person sees that no link was made and can try again. A bug is
        // reported as one, because its own run keeps its kind.
        linkText = yield* portStep(() => runPromise(createShareLinkText())).pipe(
          Effect.catch((error) => Effect.sync(() => {
            reportFailure(error);
            return null;
          })),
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

  // The page behind stays put, also when a ModalFrame already holds this lock.
  useEffect(() => (isOpen ? lockModalPageScroll() : undefined), [isOpen]);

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
              <button type="button" className="c-share-dialog__copy-btn" onClick={handleShare} aria-label={t('shareToDiscord')} title={t('shareToDiscord')} disabled={isPending} aria-busy={isPending}>
                <LinkIcon aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
