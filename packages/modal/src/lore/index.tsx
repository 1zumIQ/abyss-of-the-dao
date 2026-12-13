'use client';

import { fork } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { ModalFrame } from '@daoyuan/modal/frame';
import { modalMessages } from '@daoyuan/modal/messages';
import { animateCoverMotion, captureCoverLayout, ignoreCancelledMotion, type CoverLayout } from '../vertical-cover/cover-motion';

/** A control in the Lore bar (back, source, Wiki link), drawn like its close button. */
export const MODAL_LORE_CONTROL_CLASS_NAME = 'c-lore__control';

/** The Lore Modal's phone layout, as `lore/styles.css` draws it. */
const PHONE_QUERY = '(max-width: 47.99rem)';
const READING_MOTION_MS = 520;

function subscribePhoneViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function isPhoneViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(PHONE_QUERY).matches;
}

export type ModalLoreLayoutProps = Readonly<{
  /** The dialog's accessible name: the entry's title. */
  ariaLabel: string;
  title: ReactNode;
  /** Wrapping metadata below the title: version or source, category, host state. */
  badges?: ReactNode;
  /** Changing it returns the entry to its cover. */
  resetKey: string;
  onRequestClose(): void;
  /** The bar's leading control (back); the slot stays empty without one. */
  leadingControl?: ReactNode;
  /** Further bar controls, before close; give them `MODAL_LORE_CONTROL_CLASS_NAME`. */
  actions?: ReactNode;
  /** The artwork. Without it the entry is text only: its body is open and its title sits on the bar's axis. */
  media?: (context: { isMobileViewport: boolean }) => ReactNode;
  keywords?: ReactNode;
  summary?: ReactNode;
  /** The entry's body. */
  children: ReactNode;
}>;

/**
 * The Wiki and Workshop share this reader. The title sits beside the navigation controls on a text
 * entry, or beside the read toggle beneath its artwork. Metadata scrolls with the entry in either case.
 */
export function ModalLoreLayout({
  ariaLabel,
  title,
  badges,
  resetKey,
  onRequestClose,
  leadingControl,
  actions,
  media,
  keywords,
  summary,
  children,
}: ModalLoreLayoutProps) {
  const t = useTranslations(modalMessages);
  const hasArtwork = media !== undefined;
  const [readingKey, setReadingKey] = useState<string | null>(null);
  const reading = hasArtwork && readingKey === resetKey;
  const dialogRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousCover = useRef<CoverLayout | null>(null);
  const isMobileViewport = useSyncExternalStore(subscribePhoneViewport, isPhoneViewport, () => false);
  const toggleReading = useCallback(() => {
    const dialog = dialogRef.current;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (dialog && typeof dialog.animate === 'function' && !reduceMotion) {
      previousCover.current = captureCoverLayout(dialog);
    }
    setReadingKey(reading ? null : resetKey);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [reading, resetKey]);
  useLayoutEffect(() => {
    const before = previousCover.current;
    const dialog = dialogRef.current;
    previousCover.current = null;
    if (!before || !dialog) return;
    const motion = animateCoverMotion(dialog, before, READING_MOTION_MS);
    fork(ignoreCancelledMotion(motion.finished));
    return motion.cancel;
  }, [reading, resetKey]);
  const bodyHidden = hasArtwork && !reading;
  const toggleLabel = reading ? t('hideEntry') : t('readEntry');
  const heading = <h2 className="c-lore__title" title={ariaLabel}>{title}</h2>;
  const className = ['c-lore', !hasArtwork && 'c-lore--text', reading && 'is-collapsed']
    .filter(Boolean).join(' ');

  return (
    <ModalFrame
      ariaLabel={ariaLabel}
      dialogRef={dialogRef}
      onRequestClose={onRequestClose}
      dialogClassName={className}
      controlsClassName="c-lore__bar"
      closeButtonClassName={`${MODAL_LORE_CONTROL_CLASS_NAME} c-lore__close`}
      closeTitle={t('closeDetails')}
      closeIcon={(
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      )}
      controls={(
        <>
          {hasArtwork ? <span className="c-lore__lead">{leadingControl}</span> : <>{leadingControl}{heading}</>}
          {actions}
        </>
      )}
    >
      {media ? <div className="c-lore__media">{media({ isMobileViewport })}</div> : null}
      <div ref={contentRef} className="c-lore__content c-scroll-region">
        {hasArtwork ? (
          <header className="c-lore__header">
            {heading}
            <button
              type="button"
              className="c-lore__toggle"
              aria-expanded={reading}
              aria-label={toggleLabel}
              onClick={toggleReading}
            >
              <span className="c-lore__toggle-text">{toggleLabel}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                strokeLinejoin="round" aria-hidden="true" className="c-lore__toggle-icon">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </header>
        ) : null}
        {badges ? <div className="c-lore__badges">{badges}</div> : null}
        {keywords}
        {summary}
        <div className="c-lore__body" aria-hidden={hasArtwork ? bodyHidden : undefined} inert={bodyHidden || undefined}>
          {children}
        </div>
      </div>
    </ModalFrame>
  );
}
