'use client';

export const APPLAUSE_FEEDBACK_OPEN_EVENT = 'daoyuan:applause-feedback-open';
export const APPLAUSE_FEEDBACK_CLOSE_EVENT = 'daoyuan:applause-feedback-close';
export const APPLAUSE_FEEDBACK_ANNOUNCE_EVENT = 'daoyuan:applause-feedback-announce';
export const APPLAUSE_FEEDBACK_TRIGGER_ATTRIBUTE = 'data-applause-feedback-trigger';

export type ApplauseFeedbackOpenDetail = {
  ownerId: string;
};

export type ApplauseFeedbackAnnouncementDetail = {
  id: number;
  message: string;
};

let announcementId = 0;

export function openApplauseFeedback(ownerId: string): void {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(new CustomEvent<ApplauseFeedbackOpenDetail>(APPLAUSE_FEEDBACK_OPEN_EVENT, {
    detail: { ownerId },
  }));
}

export function closeApplauseFeedback(): void {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(new Event(APPLAUSE_FEEDBACK_CLOSE_EVENT));
}

export function announceApplauseFeedback(message: string): void {
  if (typeof document === 'undefined') return;
  announcementId += 1;
  document.dispatchEvent(new CustomEvent<ApplauseFeedbackAnnouncementDetail>(
    APPLAUSE_FEEDBACK_ANNOUNCE_EVENT,
    { detail: { id: announcementId, message } },
  ));
}

export function eventTargetsApplauseFeedbackTrigger(event: Event): boolean {
  return event.composedPath().some((target) => (
    target instanceof Element && target.hasAttribute(APPLAUSE_FEEDBACK_TRIGGER_ATTRIBUTE)
  ));
}
