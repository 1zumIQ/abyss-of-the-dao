'use client';

import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { useOptionalModalFrameOverlay, type ModalFrameOverlayRegistration } from '@daoyuan/modal/frame/overlay';
import { modalMessages } from '@daoyuan/modal/messages';
import { Button } from '@daoyuan/ui/button';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import { packageCoverTone } from '@daoyuan/ui/package-cover-tone';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

/** How far the card reaches past its button: to the end of the row of controls the button is one of. */
function rowEndOffset(button: HTMLElement): number {
  const row = button.closest('.c-modal-frame__controls') ?? button.parentElement;
  const last = row?.lastElementChild ?? button;
  return button.getBoundingClientRect().right - last.getBoundingClientRect().right;
}

/**
 * The info action of a Workshop entry: a button among the entry's other
 * actions that opens the entry's details as a card. The parts below are its
 * content, in the order description, work, release, further sections.
 */
export function EntryInfoButton({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations(modalMessages);
  const [open, setOpen] = useState(false);
  const [alignOffset, setAlignOffset] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Over an entry Modal the open card is the frame's overlay: Tab moves
  // through its links instead of the frame taking focus back. The card
  // closes itself on Escape before the frame sees it.
  const overlay = useMemo<ModalFrameOverlayRegistration | null>(() => (
    open ? { getElement: () => cardRef.current, onEscape: () => setOpen(false) } : null
  ), [open]);
  useOptionalModalFrameOverlay(overlay);
  const changeOpen = (nextOpen: boolean) => {
    if (nextOpen && buttonRef.current) setAlignOffset(rowEndOffset(buttonRef.current));
    setOpen(nextOpen);
  };
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          size="icon"
          className={className}
          aria-label={t('entryInfo')}
          onClick={(event) => event.stopPropagation()}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            strokeLinejoin="round" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4" />
            <path d="M12 8h.01" />
          </svg>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={cardRef}
        align="end"
        sideOffset={10}
        alignOffset={alignOffset}
        collisionPadding={12}
        className="c-entry-info"
        aria-label={t('entryInfo')}
      >
        <div className="c-entry-info__head" aria-hidden="true">
          <p className="c-entry-info__title">{t('entryInfo')}</p>
          <span className="c-entry-info__origin">{t('entryOrigin')}</span>
        </div>
        <dl className="c-entry-info__parts">{children}</dl>
      </PopoverContent>
    </Popover>
  );
}

/** What the entry is about, whole: the card scrolls it with everything else. */
export function EntryInfoDescription({ children }: { children: ReactNode }) {
  const t = useTranslations(modalMessages);
  return (
    <div className="c-entry-info__description">
      <dt>{t('entryDescription')}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A work's cover image as its publisher made it. */
export type EntryInfoCover = Readonly<{ url: string; blurDataURL: string }>;

/**
 * The work that publishes the entry, as a tile: its cover, its name, and an
 * optional icon link at the end. The cover is decorative; without one the
 * work's flat tone holds the title's first character.
 */
export function EntryInfoWork({
  packageId,
  title,
  cover,
  name,
  action,
}: {
  packageId: string;
  /** The work's title as text, for the placeholder. */
  title: string;
  cover: EntryInfoCover | null;
  /** The title as shown, such as a link. */
  name: ReactNode;
  action?: ReactNode;
}) {
  const t = useTranslations(modalMessages);
  const { Image } = useImageAdapter();
  const tone = packageCoverTone(packageId);
  return (
    <div className="c-entry-info__work">
      <dt>{t('entryWork')}</dt>
      <dd>
        <span
          className="c-entry-info__cover"
          aria-hidden="true"
          style={{ '--entry-cover-tone': tone.background, '--entry-cover-ink': tone.ink } as CSSProperties}
        >
          {Array.from(title.trim())[0]}
          {cover ? (
            <Image
              key={cover.url}
              src={cover.url}
              alt=""
              fill
              sizes="3rem"
              placeholder="blur"
              blurDataURL={cover.blurDataURL}
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          ) : null}
        </span>
        <span className="c-entry-info__work-name">{name}</span>
        {action ? <span className="c-entry-info__work-action">{action}</span> : null}
      </dd>
    </div>
  );
}

/** The release of the work the entry is shown from. */
export function EntryInfoRelease({ version }: { version: string }) {
  const t = useTranslations(modalMessages);
  return (
    <div className="c-entry-info__release">
      <dt>{t('entryRelease')}</dt>
      <dd><span className="c-entry-info__version">{version}</span></dd>
    </div>
  );
}

/** A further section under a hairline: its label with an optional count and action, then its content. A list shows as chips. */
export function EntryInfoSection({
  label,
  count,
  action,
  children,
}: {
  label: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="c-entry-info__section">
      <dt data-count={count}>{label}</dt>
      <dd>
        {action ? <div className="c-entry-info__section-action">{action}</div> : null}
        <div className="c-entry-info__section-content">{children}</div>
      </dd>
    </div>
  );
}
