'use client';

export const APPLAUSE_LONG_PRESS_CLAIM_EVENT = 'daoyuan:applause-long-press-claim';

export type ApplauseLongPressClaimDetail = {
  ownerId: string;
};

export function claimApplauseLongPress(ownerId: string): void {
  document.dispatchEvent(new CustomEvent<ApplauseLongPressClaimDetail>(
    APPLAUSE_LONG_PRESS_CLAIM_EVENT,
    { detail: { ownerId } },
  ));
}
