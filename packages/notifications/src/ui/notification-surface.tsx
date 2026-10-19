'use client';

import { useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';
import { Popover } from '@base-ui/react/popover';

import { useTranslations } from '@daoyuan/i18n/react';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@daoyuan/ui/drawer';

import { notificationMessages } from './messages';
import {
  NotificationBackButton,
  NotificationDetailView,
  NotificationListView,
  NotificationRefreshButton,
} from './notification-views';
import type { NotificationsClient } from './use-notifications';

export type NotificationSurfaceProps = Readonly<{
  client: NotificationsClient;
  open: boolean;
  surface: 'desktop' | 'mobile';
  anchor: HTMLButtonElement | null;
  detailId: string | null;
  onDetailChange(id: string | null): void;
  onOpenChange(open: boolean): void;
  onCloseAutoFocus: ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
}>;

type SurfaceBranchProps = NotificationSurfaceProps & Readonly<{
  itemButtons: RefObject<Map<string, HTMLButtonElement>>;
  onBack(): void;
}>;

/** Keeps focus on the Back affordance while a detail is displayed. */
function useBackButtonFocus(detailId: string | null) {
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (detailId) backButton.current?.focus();
  }, [detailId]);
  return backButton;
}

function DesktopListPopover({ client, open, anchor, itemButtons, finalFocus, onDetailChange, onOpenChange }: SurfaceBranchProps & {
  finalFocus(): false | HTMLElement | null;
}) {
  const t = useTranslations(notificationMessages);
  return (
    <Popover.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onOpenChange(false); }}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="c-notification-popover__positioner"
        >
          <Popover.Popup className="c-notification-popover" finalFocus={finalFocus}>
            <Popover.Arrow className="c-notification-popover__arrow" />
            <div className="c-notifications__header">
              <Popover.Title className="c-notifications__title">{t('notifications')}</Popover.Title>
              <NotificationRefreshButton onRefresh={() => { void client.refresh(); }} />
            </div>
            <div className="c-notifications__scroll">
              <NotificationListView client={client} itemButtons={itemButtons} onOpenDetail={onDetailChange} />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DesktopDetailDialog({ client, open, detailId, onBack, onOpenChange, onCloseAutoFocus }: SurfaceBranchProps) {
  const t = useTranslations(notificationMessages);
  const backButton = useBackButtonFocus(detailId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="c-notifications c-notifications--dialog"
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="c-notifications__header">
          <NotificationBackButton buttonRef={backButton} onBack={onBack} />
          <DialogTitle className="c-notifications__title">{t('notifications')}</DialogTitle>
          <NotificationRefreshButton onRefresh={() => { void client.refresh(); }} />
        </div>
        <div className="c-notifications__scroll">
          {detailId ? <NotificationDetailView client={client} detailId={detailId} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MobileNotificationDrawer({ client, open, detailId, itemButtons, onDetailChange, onBack, onOpenChange }: SurfaceBranchProps) {
  const t = useTranslations(notificationMessages);
  const backButton = useBackButtonFocus(detailId);
  return (
    <Drawer open={open} direction="bottom" onOpenChange={onOpenChange}>
      <DrawerContent className="c-notifications c-notifications--drawer" aria-describedby={undefined}>
        <DrawerHeader className="c-notifications__header">
          {detailId ? <NotificationBackButton buttonRef={backButton} onBack={onBack} /> : null}
          <DrawerTitle className="c-notifications__title">{t('notifications')}</DrawerTitle>
          <NotificationRefreshButton onRefresh={() => { void client.refresh(); }} />
        </DrawerHeader>
        <div className="c-notifications__scroll" data-vaul-no-drag>
          {detailId ? (
            <NotificationDetailView client={client} detailId={detailId} />
          ) : (
            <NotificationListView client={client} itemButtons={itemButtons} onOpenDetail={onDetailChange} />
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export default function NotificationSurface(props: NotificationSurfaceProps) {
  const itemButtons = useRef(new Map<string, HTMLButtonElement>());
  // The popover's focus return settles in a microtask after unmount; while a
  // detail dialog takes over, that return must not steal the dialog's focus.
  // A layout effect commits the flag before that microtask can read it.
  const detailOpenRef = useRef(false);
  useLayoutEffect(() => {
    detailOpenRef.current = props.detailId !== null;
  }, [props.detailId]);

  function backToList() {
    const previous = props.detailId;
    props.onDetailChange(null);
    requestAnimationFrame(() => { if (previous) itemButtons.current.get(previous)?.focus(); });
  }

  const branchProps = { ...props, itemButtons, onBack: backToList };

  if (props.surface === 'mobile') {
    return <MobileNotificationDrawer {...branchProps} />;
  }
  if (props.detailId !== null) {
    return <DesktopDetailDialog {...branchProps} />;
  }
  return (
    <DesktopListPopover
      {...branchProps}
      finalFocus={() => (detailOpenRef.current ? false : props.anchor)}
    />
  );
}
