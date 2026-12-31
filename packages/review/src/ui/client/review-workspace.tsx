'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useEffect, type ReactNode, type RefObject } from 'react';
import { PanelRightOpen } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';
import { MobileShellDock, MobileShellDockAction } from '@daoyuan/ui/mobile-shell';
import {
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import {
  WorkshopSideDrawerContent,
  WorkshopSideDrawerTitle,
} from '@daoyuan/workshop-client/shell/WorkshopSideDrawer';
import { SideDrawer, SideDrawerTrigger } from '@daoyuan/ui/side-drawer';

/** Opens the workspace from the page head. */
export function ReviewWorkspaceButton({ onOpen, open }: Readonly<{ onOpen(): void; open: boolean }>) {
  const translateCopy = useTranslations(messages);
  return (
    <Button
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={(event) => {
        // Safari leaves a clicked button unfocused, and closing the workspace returns focus here.
        event.currentTarget.focus({ preventScroll: true });
        onOpen();
      }}
      type="button"
      variant="outline"
    >
      <PanelRightOpen aria-hidden="true" data-icon="inline-start" />
      {translateCopy("reviewworkspace.reviewWorkspace")}
    </Button>
  );
}

export function ReviewWorkspace({
  analysis = null,
  checks,
  children,
  decision,
  onOpen,
  onOpenChange,
  onOpenChangeComplete,
  open,
  returnFocusRef,
  targetId,
}: Readonly<{
  /** Opaque advisory analysis, beside the workspace where the viewport leaves room and in its flow otherwise. */
  analysis?: ReactNode;
  checks: ReactNode;
  children: ReactNode;
  decision: ReactNode;
  onOpen(): void;
  onOpenChange(open: boolean): void;
  onOpenChangeComplete?(open: boolean): void;
  open: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
  targetId: string;
}>) {
  const translateCopy = useTranslations(messages);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ block: 'start' });
    });
    return () => { cancelAnimationFrame(frame); };
  }, [open, targetId]);

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      swipeDirection="right"
    >
      {children}
      {/* Phones hide the page head and its button, and open the workspace from the shell's dock. */}
      <MobileShellDock>
        <SideDrawerTrigger
          render={(
            <MobileShellDockAction
              icon={<PanelRightOpen aria-hidden="true" />}
              onClick={onOpen}
              variant="primary"
            >
              {translateCopy("reviewworkspace.reviewWorkspace")}
            </MobileShellDockAction>
          )}
        />
      </MobileShellDock>
      <WorkshopSideDrawerContent
        className="c-review-workspace"
        closeLabel={translateCopy("reviewworkspace.closeReviewWorkspace")}
        finalFocus={() => returnFocusRef.current ?? true}
        size="wide"
      >
        <WorkshopOverlayHeader>
          <WorkshopSideDrawerTitle>{translateCopy("reviewworkspace.reviewWorkspace")}</WorkshopSideDrawerTitle>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody className="c-review-workspace__body">
          {checks}
          {analysis === null ? null : (
            // Swiping over the cards scrolls and selects code instead of dismissing the drawer.
            <div className="c-review-workspace__analysis c-scroll-region" data-base-ui-swipe-ignore="">{analysis}</div>
          )}
          {decision}
        </WorkshopOverlayBody>
      </WorkshopSideDrawerContent>
    </SideDrawer>
  );
}
