'use client';

export const APPLAUSE_AUTH_REQUIRED_EVENT = 'daoyuan:applause-auth-required';
export const APPLAUSE_SURFACE_DISMISS_EVENT = 'daoyuan:applause-surface-dismiss';

export type ApplauseAuthRequiredDetail = {
  reason: 'expired';
};

export function announceApplauseAuthRequired(): void {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(new CustomEvent<ApplauseAuthRequiredDetail>(
    APPLAUSE_AUTH_REQUIRED_EVENT,
    { detail: { reason: 'expired' } },
  ));
}
