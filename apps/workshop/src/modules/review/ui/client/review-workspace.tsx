'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';

import { useEffect, type ReactNode, type RefObject } from 'react';

import { ReviewWorkspaceTrigger } from '@/modules/review/ui/display/ReviewWorkspaceTrigger';
import {
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
  WorkshopSideDrawer,
  WorkshopSideDrawerContent,
  WorkshopSideDrawerDescription,
  WorkshopSideDrawerTitle,
} from '@/modules/shell/ui/WorkshopOverlay';

export function ReviewWorkspace({
  checks,
  children,
  decision,
  onOpen,
  onOpenChange,
  open,
  returnFocusRef,
  targetId,
}: Readonly<{
  checks: ReactNode;
  children: ReactNode;
  decision: ReactNode;
  onOpen(): void;
  onOpenChange(open: boolean): void;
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
    <WorkshopSideDrawer open={open} onOpenChange={onOpenChange} swipeDirection="right">
      {children}
      <ReviewWorkspaceTrigger
        label={translateCopy("reviewworkspace.reviewWorkspace")}
        onOpen={onOpen}
      />
      <WorkshopSideDrawerContent
        className="c-review-workspace"
        closeLabel={translateCopy("reviewworkspace.closeReviewWorkspace")}
        finalFocus={() => returnFocusRef.current ?? true}
        size="wide"
      >
        <WorkshopOverlayHeader>
          <WorkshopSideDrawerTitle>{translateCopy("reviewworkspace.reviewWorkspace")}</WorkshopSideDrawerTitle>
          <WorkshopSideDrawerDescription>
            {translateCopy("reviewworkspace.reviewDependenciesPublicationAndDecisionWithoutLeaving")}
          </WorkshopSideDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody className="c-review-workspace__body">
          {decision}
          {checks}
        </WorkshopOverlayBody>
      </WorkshopSideDrawerContent>
    </WorkshopSideDrawer>
  );
}
