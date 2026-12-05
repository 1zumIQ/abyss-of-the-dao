'use client';

import { useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { useOptionalModalFrameOverlay, type ModalFrameOverlayRegistration } from '@daoyuan/modal/frame/overlay';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import { messages } from './messages';
import { WorkshopProvenance } from './WorkshopProvenance';
import type { WorkshopEntryView } from './workshop-entry';

/**
 * The info action of a Workshop entry: a button among the entry's other
 * actions that opens its provenance as a card headed by its Workshop origin. The facts grid of a Workshop entry holds
 * what a builtin entry's does, so where the entry comes from is asked for
 * here, not shown beside its facts.
 */
export function WorkshopInfoButton({
  entry,
  openLinksInNewTab,
  className,
}: {
  entry: WorkshopEntryView;
  openLinksInNewTab?: boolean;
  className?: string;
}) {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  // Over an entry Modal the open card is the frame's overlay: Tab moves
  // through its links instead of the frame taking focus back. The card
  // closes itself on Escape before the frame sees it.
  const overlay = useMemo<ModalFrameOverlayRegistration | null>(() => (
    open ? { getElement: () => cardRef.current, onEscape: () => setOpen(false) } : null
  ), [open]);
  useOptionalModalFrameOverlay(overlay);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('c-icon-button', className)}
          aria-label={t('entryInfo')}
          onClick={(event) => event.stopPropagation()}
        >
          <Info aria-hidden="true" className="size-5" />
        </Button>
      </PopoverTrigger>
      {/* An action drawer stays open under a layer one of its actions opened. */}
      {/* 0.625rem under its button, 0.25rem past the button's end. */}
      <PopoverContent ref={cardRef} align="end" sideOffset={10} alignOffset={-4} className="c-workshop-info" aria-label={t('entryInfo')} data-action-drawer-layer="">
        <div className="c-workshop-info__head">
          <p className="c-workshop-info__title" aria-hidden="true">{t('entryInfo')}</p>
          <span className="c-workshop-info__origin" aria-hidden="true">{t('workshopSource')}</span>
        </div>
        <WorkshopProvenance entry={entry} openInNewTab={openLinksInNewTab} />
      </PopoverContent>
    </Popover>
  );
}
