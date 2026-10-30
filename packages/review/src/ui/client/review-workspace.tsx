'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useEffect, type ReactNode, type RefObject } from 'react';
import { PanelRightOpen } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';
import {
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
  WorkshopSideDrawer,
  WorkshopSideDrawerContent,
  WorkshopSideDrawerTitle,
  WorkshopSideDrawerTrigger,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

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
    <WorkshopSideDrawer
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      swipeDirection="right"
    >
      {children}
      <WorkshopSideDrawerTrigger
        render={(
          <Button
            aria-label={translateCopy("reviewworkspace.reviewWorkspace")}
            className="c-review-workspace__trigger c-review-workspace__trigger--dock"
            onClick={onOpen}
            size="lg"
            type="button"
          >
            <PanelRightOpen aria-hidden="true" data-icon="inline-start" />
            <span className="c-review-workspace__trigger-label">{translateCopy("reviewworkspace.reviewWorkspace")}</span>
          </Button>
        )}
      />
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
    </WorkshopSideDrawer>
  );
}
