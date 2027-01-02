'use client';

import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import { useTranslations } from '@daoyuan/i18n/react';
import { fieldHandlesEscape } from '@daoyuan/previewer/ui/field-escape';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Button } from '@daoyuan/ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@daoyuan/ui/drawer';
import { ChevronLeft, IdCard, LayoutGrid, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

import type { ConfigurationSourceStatus } from './ConfigurationMap';
import styles from './configuration.module.css';

/** What a phone sheet holds: the selection, a category's list, the category tiles, the whole card's checks, search. */
export type ConfigurationPhoneSheet = 'item' | 'category' | 'browse' | 'checks' | 'search';

export type ConfigurationPhoneChecksTab = 'checks' | 'adjustments';

/** A drag on the sheet's grip shorter than this reads as a tap. */
const GRIP_DRAG = 24;

interface ConfigurationPhoneProps {
  hasCard: boolean;
  surface: ConfigurationSurface;
  itemCount: number;
  /** The open sheet, or none: the map alone. */
  sheet: ConfigurationPhoneSheet | null;
  onCloseSheet(): void;
  onOpenSearch(): void;
  onOpenBrowse(): void;
  /** The folded overview map, or a focused neighbourhood. */
  map: ReactNode;
  item: Readonly<{ title: string; expandedCore: boolean; details: ReactNode; identity?: ConfigurationPhoneItemIdentity }> | null;
  category: ReactNode;
  browse: ReactNode;
  /** Results under the shell's search field, which replaces the top bar while searching. */
  search: Readonly<{ results: ReactNode }>;
  checks: Readonly<{
    count: number;
    adjustments: number;
    checks: ReactNode;
    diff: ReactNode;
    /** Undo beside Auto-resolve in Checks or Reset all in Adjustments. */
    actions?: ReactNode;
    adjustmentActions?: ReactNode;
  }>;
  sourceStatus: ConfigurationSourceStatus | undefined;
  /** Over the open sheet or the results, which cover the page's notifications. */
  notice: ReactNode;
  checksTab: ConfigurationPhoneChecksTab;
  onChecksTabChange(tab: ConfigurationPhoneChecksTab): void;
}

/** An item's identity in its sheet's head: the type's tile, its type tag, then its version and who made it. */
export type ConfigurationPhoneItemIdentity = Readonly<{ key: string; icon: ReactNode; tag: string | null; meta: ReactNode }>;

function SheetHead({
  title,
  description,
  leading,
  identity,
  closeLabel,
  onClose,
}: Readonly<{
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  identity?: ConfigurationPhoneItemIdentity;
  closeLabel: string;
  onClose(): void;
}>) {
  return (
    <div className={styles.phoneSheet__head}>
      {leading}
      {identity ? <span aria-hidden="true" className={styles.ihead__tile}>{identity.icon}</span> : null}
      <div className={styles.phoneSheet__title}>
        {identity?.tag ? (
          <div className={styles.phoneSheet__heading}>
            <DrawerTitle>{title}</DrawerTitle>
            <span className={styles.tag}>{identity.tag}</span>
          </div>
        ) : <DrawerTitle>{title}</DrawerTitle>}
        {identity ? <p className={styles.phoneSheet__meta}>{identity.meta}</p> : null}
        {description ? <DrawerDescription>{description}</DrawerDescription> : null}
      </div>
      <Button aria-label={closeLabel} className={styles.phoneSheet__close} onClick={onClose} size="icon" type="button" variant="outline">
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
  sourceStatus,
  notice,
}: ConfigurationPhoneProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  // An item's sheet rests at half height; pulling it up shows the entries.
  const [raised, setRaised] = useState<{ item: string; up: boolean } | null>(null);
  const itemKey = item?.identity?.key ?? item?.title;
  const itemRaised = sheet === 'item' && raised !== null && raised.item === itemKey && raised.up;
  const hostNotice = notice ? <div className={styles.phone__notice}>{notice}</div> : null;
  const grip = useRef<{ pointerId: number; y: number } | null>(null);
  const dragged = useRef(false);
  const half = sheet === 'item' && !itemRaised;

  const raise = (up: boolean) => {
    if (itemKey) setRaised({ item: itemKey, up });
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
        <SheetHead
          closeLabel={t('phone.closeSheet', { title: item.title })}
          identity={item.identity}
          onClose={onCloseSheet}
          title={item.title}
        />
        <div className={styles.phoneSheet__body} data-detail="item" key={itemKey}>{item.details}</div>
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
          description={t(surface === 'tavern' ? 'phone.commitTavern' : 'phone.commitFile')}
          onClose={onCloseSheet}
          title={t('phone.sheet.checks')}
        />
        <div className={styles.phoneSheet__tools}>
          <div aria-label={t('phone.sheet.checks')} className="c-segmented c-segmented--fill" role="tablist">
            {(['checks', 'adjustments'] as const).map((candidate) => (
              <button
                aria-selected={checksTab === candidate}
                className="c-segmented__item"
                key={candidate}
                onClick={() => onChecksTabChange(candidate)}
                role="tab"
                type="button"
              >
                {t(candidate === 'checks' ? 'inspector.checks' : 'inspector.adjustments')}
                {' · '}
                {candidate === 'checks' ? checks.count : checks.adjustments}
              </button>
            ))}
          </div>
          {(checksTab === 'checks' ? checks.actions : checks.adjustmentActions) ? (
            <div className={styles.phoneSheet__actions}>
              {checksTab === 'checks' ? checks.actions : checks.adjustmentActions}
            </div>
          ) : null}
        </div>
        <div className={styles.phoneSheet__body}>{checksTab === 'checks' ? checks.checks : checks.diff}</div>
      </>
    );
  }
  // Search is no sheet: the shell's field takes the top bar and the results fill the page under it.
  const searching = sheet === 'search';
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
    <div className={styles.phone} data-core={item?.expandedCore || undefined} data-searching={searching || undefined} data-sheet={open ? sheet : undefined}>
      {hasCard && !searching ? (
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
          <span aria-hidden="true" className={styles.phone__emptyIcon}><IdCard /></span>
          <h2>{sourceStatus?.title ?? t(surface === 'tavern' ? 'map.emptyTavern.title' : 'map.empty.title')}</h2>
          <p>{sourceStatus?.text ?? t(surface === 'tavern' ? 'phone.emptyTavern.text' : 'phone.empty.text')}</p>
        </div>
      )}
      {hasCard && searching ? (
        <div className={styles.phoneResults}>{hostNotice}{search.results}</div>
      ) : null}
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
          data-core={item?.expandedCore || undefined}
          data-size={half ? 'half' : 'full'}
          onEscapeKeyDown={(event) => {
            if (fieldHandlesEscape(event)) event.preventDefault();
          }}
          // The map, dock and tab bar stay usable under a sheet: a press outside it does not close it.
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => event.preventDefault()}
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
          {/* Under the grip, the content scrolls as one when a short screen squeezes it. Each sheet gets its own
              scroller, so a category opened from a scrolled Browse starts at its top. */}
          {open ? <div key={sheet} className={styles.phoneSheet__content}>{hostNotice}{content}</div> : null}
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
