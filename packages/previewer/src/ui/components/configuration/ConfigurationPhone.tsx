'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@daoyuan/ui/drawer';
import { ChevronLeft, LayoutGrid, Search, Waypoints, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

import styles from './configuration.module.css';

/** What a phone sheet holds: the selection, a category's list, the category tiles, the whole card's checks, search. */
export type ConfigurationPhoneSheet = 'item' | 'category' | 'browse' | 'checks' | 'search';

export type ConfigurationPhoneChecksTab = 'checks' | 'adjustments';

/** A drag on the sheet's grip shorter than this reads as a tap. */
const GRIP_DRAG = 24;

interface ConfigurationPhoneProps {
  hasCard: boolean;
  surface: 'file' | 'tavern';
  itemCount: number;
  /** The open sheet, or none: the map alone. */
  sheet: ConfigurationPhoneSheet | null;
  onCloseSheet(): void;
  onOpenSearch(): void;
  onOpenBrowse(): void;
  /** The folded overview map, or a focused neighbourhood. */
  map: ReactNode;
  item: Readonly<{ title: string; details: ReactNode }> | null;
  category: ReactNode;
  browse: ReactNode;
  search: Readonly<{ field: ReactNode; results: ReactNode }>;
  checks: Readonly<{
    count: number;
    adjustments: number;
    checks: ReactNode;
    diff: ReactNode;
    /** Auto-resolve, Undo and Reset all, in the sheet's header. */
    actions?: ReactNode;
  }>;
  checksTab: ConfigurationPhoneChecksTab;
  onChecksTabChange(tab: ConfigurationPhoneChecksTab): void;
}

function SheetHead({
  title,
  description,
  leading,
  closeLabel,
  onClose,
}: Readonly<{ title: ReactNode; description?: ReactNode; leading?: ReactNode; closeLabel: string; onClose(): void }>) {
  return (
    <div className={styles.phoneSheet__head}>
      {leading}
      <div className={styles.phoneSheet__title}>
        <DrawerTitle>{title}</DrawerTitle>
        {description ? <DrawerDescription>{description}</DrawerDescription> : null}
      </div>
      <Button aria-label={closeLabel} onClick={onClose} size="icon-sm" type="button" variant="outline">
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * The phone (≤40rem) configuration page. It never scrolls: one row holds Search and Browse, the map fills the rest,
 * and sheets rise over the map for an item, Checks and Adjustments, Browse and Search. The dock and the tab bar
 * float over each sheet's clear foot, so a sheet's content ends above them.
 */
export function ConfigurationPhone({
  hasCard,
  surface,
  itemCount,
  sheet,
  onCloseSheet,
  onOpenSearch,
  onOpenBrowse,
  map,
  item,
  category,
  browse,
  search,
  checks,
  checksTab,
  onChecksTabChange,
}: ConfigurationPhoneProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  // An item's sheet rests at half height; pulling it up shows the entries.
  const [raised, setRaised] = useState<{ item: string; up: boolean } | null>(null);
  const itemRaised = sheet === 'item' && item !== null && raised?.item === item.title && raised.up;
  const grip = useRef<{ pointerId: number; y: number } | null>(null);
  const dragged = useRef(false);
  const half = sheet === 'item' && !itemRaised;

  const raise = (up: boolean) => {
    if (item) setRaised({ item: item.title, up });
  };
  const onGripDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    grip.current = { pointerId: event.pointerId, y: event.clientY };
  };
  const onGripUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = grip.current;
    grip.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    const dy = event.clientY - start.y;
    if (Math.abs(dy) < GRIP_DRAG) return;
    dragged.current = true;
    if (dy < 0) raise(true);
    else if (itemRaised) raise(false);
    else onCloseSheet();
  };
  // A drag already acted on release; a tap or a key toggles an item's height and lowers the other sheets.
  const onGripClick = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (sheet === 'item') raise(!itemRaised);
    else onCloseSheet();
  };

  // Each sheet is a dialog named by its title.
  let content: ReactNode = null;
  if (sheet === 'item' && item) {
    content = (
      <>
        <SheetHead closeLabel={t('phone.closeSheet', { title: item.title })} onClose={onCloseSheet} title={item.title} />
        <div className={styles.phoneSheet__body} data-detail="item">{item.details}</div>
      </>
    );
  } else if (sheet === 'category') {
    content = <div className={styles.phoneSheet__body} data-fill="true">{category}</div>;
  } else if (sheet === 'browse') {
    content = (
      <>
        <SheetHead
          closeLabel={t('phone.closeSheet', { title: t('rail.title') })}
          description={t('phone.browseMeta', { count: itemCount })}
          onClose={onCloseSheet}
          title={t('rail.title')}
        />
        <div className={styles.phoneSheet__body}>{browse}</div>
      </>
    );
  } else if (sheet === 'checks') {
    content = (
      <>
        <SheetHead
          closeLabel={t('phone.closeSheet', { title: t('phone.sheet.checks') })}
          description={t(surface === 'tavern' ? 'map.emptyTavern.hint' : 'phone.commitFile')}
          onClose={onCloseSheet}
          title={t('phone.sheet.checks')}
        />
        <div className={styles.phoneSheet__tools}>
          <div aria-label={t('phone.sheet.checks')} className={cn('c-segmented', styles.phoneSheet__tabs)} role="group">
            {(['checks', 'adjustments'] as const).map((candidate) => (
              <button
                aria-pressed={checksTab === candidate}
                className="c-segmented__item"
                key={candidate}
                onClick={() => onChecksTabChange(candidate)}
                type="button"
              >
                {t(candidate === 'checks' ? 'inspector.checks' : 'inspector.adjustments')}
                {' · '}
                <b>{candidate === 'checks' ? checks.count : checks.adjustments}</b>
              </button>
            ))}
          </div>
          {checks.actions ? <div className={styles.phoneSheet__actions}>{checks.actions}</div> : null}
        </div>
        <div className={styles.phoneSheet__body}>{checksTab === 'checks' ? checks.checks : checks.diff}</div>
      </>
    );
  } else if (sheet === 'search') {
    content = (
      <>
        <div className={styles.phoneSheet__search}>
          <DrawerTitle className="sr-only">{t('search.label')}</DrawerTitle>
          {search.field}
          <Button onClick={onCloseSheet} type="button" variant="ghost">{t('phone.cancel')}</Button>
        </div>
        <div className={styles.phoneSheet__body} data-fill="true">{search.results}</div>
      </>
    );
  }
  const open = content !== null;

  // The drawer's dialog stops pointer input outside it as it opens, and vaul's non-modal mode only lifts that for
  // an uncontrolled drawer. As vaul does, give the page back its pointer once the sheet is up: the map pans and
  // selects under a sheet, and the dock and tab bar stay in reach.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      document.body.style.pointerEvents = 'auto';
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <div className={styles.phone} data-sheet={open ? sheet : undefined}>
      {hasCard ? (
        <div className={styles.phone__find}>
          <button className={styles.phone__search} onClick={onOpenSearch} type="button">
            <Search aria-hidden="true" />
            <span>{t('phone.search', { count: itemCount })}</span>
          </button>
          <Button
            aria-expanded={sheet === 'browse' || sheet === 'category'}
            className={styles.phone__browse}
            onClick={onOpenBrowse}
            type="button"
            variant="outline"
          >
            <LayoutGrid aria-hidden="true" data-icon="inline-start" />
            {t('rail.title')}
          </Button>
        </div>
      ) : null}
      {hasCard ? map : (
        <div className={styles.phone__empty}>
          <span aria-hidden="true" className={styles.phone__emptyIcon}><Waypoints /></span>
          <h2>{t(surface === 'tavern' ? 'map.emptyTavern.title' : 'map.empty.title')}</h2>
          <p>{t(surface === 'tavern' ? 'map.emptyTavern.text' : 'map.empty.text')}</p>
        </div>
      )}
      <Drawer
        dismissible
        handleOnly
        modal={false}
        noBodyStyles
        onOpenChange={(next) => {
          if (!next) onCloseSheet();
        }}
        open={open}
      >
        <DrawerContent
          aria-describedby={undefined}
          className={styles.phoneSheet}
          data-size={half ? 'half' : 'full'}
          // The map, dock and tab bar stay usable under a sheet: a press outside it does not close it.
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            if (sheet !== 'search') event.preventDefault();
          }}
          showCloseButton={false}
        >
          <button
            aria-label={sheet === 'item' ? t(itemRaised ? 'phone.lower' : 'phone.raise') : t('phone.lower')}
            className={styles.phoneSheet__grip}
            onClick={onGripClick}
            onPointerCancel={() => { grip.current = null; }}
            onPointerDown={onGripDown}
            onPointerUp={onGripUp}
            type="button"
          />
          {sheet === 'category' ? (
            <DrawerTitle className="sr-only">{t('rail.title')}</DrawerTitle>
          ) : null}
          {content}
        </DrawerContent>
      </Drawer>
    </div>
  );
}

/** Browse's way back, before a category's own title. */
export function ConfigurationPhoneBack({ onBack }: Readonly<{ onBack(): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  return (
    <Button className={styles.phoneSheet__back} onClick={onBack} size="sm" type="button" variant="ghost">
      <ChevronLeft aria-hidden="true" data-icon="inline-start" />
      {t('rail.title')}
    </Button>
  );
}
