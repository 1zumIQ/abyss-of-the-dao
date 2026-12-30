'use client';

import { fork } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { ModalFrame } from '@daoyuan/modal/frame';
import { modalMessages } from '@daoyuan/modal/messages';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { useMediaQuery } from '@daoyuan/ui/use-media-query';
import { animateCoverMotion, captureCoverLayout, ignoreCancelledMotion, type CoverLayout } from '../vertical-cover/cover-motion';

/** A control in the Lore bar (back, source, Wiki link), drawn like its close button. */
export const MODAL_LORE_CONTROL_CLASS_NAME = 'c-lore__control';

/** The Lore Modal's phone layout, as `lore/styles.css` draws it. */
const MODAL_LORE_PHONE_QUERY = '(max-width: 47.99rem)';
const READING_MOTION_MS = 520;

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
  actions?: (context: { isMobileViewport: boolean }) => ReactNode;
  /** The artwork. Without it the entry is text only: its body is open and its title sits on the bar's axis. */
  media?: (context: { isMobileViewport: boolean }) => ReactNode;
  /** What precedes the body: the entry's keywords and other panels. */
  keywords?: ReactNode;
  /** `code` is wide and tall enough for lines of code; reading is the default. */
  size?: 'reading' | 'code';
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
  size = 'reading',
  children,
}: ModalLoreLayoutProps) {
  const t = useTranslations(modalMessages);
  const hasArtwork = media !== undefined;
  const [readingKey, setReadingKey] = useState<string | null>(null);
  const reading = hasArtwork && readingKey === resetKey;
  const dialogRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const previousCover = useRef<CoverLayout | null>(null);
  const isMobileViewport = useMediaQuery(MODAL_LORE_PHONE_QUERY, false);
  const toggleReading = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.animate === 'function' && !prefersReducedMotion()) {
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
  // The header keeps its place over the scrolling body, so sticky code tools stop below its one or two lines.
  useEffect(() => {
    const header = headerRef.current;
    if (!hasArtwork || !header || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      header.parentElement?.style.setProperty('--code-viewer-start', `${header.offsetHeight}px`);
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, [hasArtwork]);
  const bodyHidden = hasArtwork && !reading;
  const toggleLabel = reading ? t('hideEntry') : t('readEntry');
  const heading = <h2 className="c-lore__title" title={ariaLabel}>{title}</h2>;
  const className = ['c-lore', size === 'code' && 'c-lore--code', !hasArtwork && 'c-lore--text', reading && 'is-collapsed']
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
          {actions?.({ isMobileViewport })}
        </>
      )}
    >
      {media ? <div className="c-lore__media">{media({ isMobileViewport })}</div> : null}
      <div ref={contentRef} className="c-lore__content c-scroll-region">
        {hasArtwork ? (
          <header ref={headerRef} className="c-lore__header">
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
        <div className="c-lore__body" aria-hidden={hasArtwork ? bodyHidden : undefined} inert={bodyHidden || undefined}>
          {children}
        </div>
      </div>
    </ModalFrame>
  );
}
