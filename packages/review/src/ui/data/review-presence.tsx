'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  REVIEW_PRESENCE_HEARTBEAT_SECONDS,
  reviewSubmissionPresenceResponseSchemaV1,
  type ReviewSubmissionPresenceV1,
} from '@daoyuan/review/domain';
import { reviewSubmissionPresenceApiPath } from '@daoyuan/review/ui/routes';

import { messages } from './messages';

type PresentReviewers = ReviewSubmissionPresenceV1['others'];

/** Focusing the page renews presence at once unless a heartbeat went out this recently. */
const FOCUS_RENEWAL_GAP_MILLISECONDS = 10_000;

const presenceRequest = Object.freeze({
  mode: 'same-origin',
  credentials: 'same-origin',
  cache: 'no-store',
  referrerPolicy: 'same-origin',
} satisfies RequestInit);

/**
 * Keeps the viewer's presence on an open, undecided submission: a heartbeat when the page opens,
 * every 30 seconds and when it regains focus, and a leave when it closes. Returns the other
 * reviewers the last heartbeat named. Presence is advisory, so a failed heartbeat keeps the last
 * answer and reports nothing.
 */
export function useReviewSubmissionPresence(
  submissionId: string,
  active: boolean,
): PresentReviewers {
  const [state, setState] = useState<Readonly<{ submissionId: string; others: PresentReviewers }>>({
    submissionId,
    others: [],
  });

  useEffect(() => {
    if (!active) return undefined;
    const pathname = reviewSubmissionPresenceApiPath(submissionId);
    let disposed = false;
    let inFlight = false;
    let lastSent = 0;

    async function renew(): Promise<void> {
      if (inFlight) return;
      inFlight = true;
      lastSent = Date.now();
      try {
        const response = await fetch(pathname, { ...presenceRequest, method: 'PUT' });
        if (!response.ok) return;
        const parsed = reviewSubmissionPresenceResponseSchemaV1.safeParse(await response.json());
        if (parsed.success && !disposed) setState({ submissionId, others: parsed.data.data.others });
      } catch {
        // The next heartbeat tries again.
      } finally {
        inFlight = false;
      }
    }

    function renewOnFocus(): void {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSent < FOCUS_RENEWAL_GAP_MILLISECONDS) return;
      void renew();
    }

    function leave(): void {
      // keepalive lets the request outlive a closing page.
      void fetch(pathname, { ...presenceRequest, method: 'DELETE', keepalive: true }).catch(() => undefined);
    }

    void renew();
    const timer = window.setInterval(() => { void renew(); }, REVIEW_PRESENCE_HEARTBEAT_SECONDS * 1000);
    window.addEventListener('focus', renewOnFocus);
    document.addEventListener('visibilitychange', renewOnFocus);
    window.addEventListener('pagehide', leave);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', renewOnFocus);
      document.removeEventListener('visibilitychange', renewOnFocus);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [active, submissionId]);

  return active && state.submissionId === submissionId ? state.others : [];
}

/** Warns that other reviewers have the submission open: only the first decision is recorded. */
export function ReviewPresenceNotice({ others }: Readonly<{ others: PresentReviewers }>) {
  const translateCopy = useTranslations(messages);
  if (others.length === 0) return null;
  const names = others.map((reviewer) => `${reviewer.displayName} @${reviewer.username}`).join(', ');
  return (
    <p className="c-review-presence" role="status">
      <Users aria-hidden="true" />
      <span>
        {translateCopy(others.length === 1 ? 'reviewpresence.oneOtherReviewer' : 'reviewpresence.otherReviewers', {
          names,
        })}
      </span>
    </p>
  );
}
