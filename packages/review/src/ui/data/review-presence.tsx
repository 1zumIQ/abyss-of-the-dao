'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as Schedule from 'effect/Schedule';
import type * as Scope from 'effect/Scope';
import { Users } from 'lucide-react';
import { useState } from 'react';

import { listen } from '@daoyuan/effect-kit/dom';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';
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

/** A heartbeat that named no reviewers: the request failed, or its answer was refused or unreadable. */
class PresenceHeartbeatFailed extends Data.TaggedError('PresenceHeartbeatFailed')<{
  readonly reason: 'request' | 'status' | 'response';
  readonly status?: number | undefined;
  readonly cause?: unknown;
}> {}

const sendHeartbeat = Effect.fn('review.presence-heartbeat')(function* (pathname: string) {
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(pathname, { ...presenceRequest, method: 'PUT', signal }),
    catch: (cause) => new PresenceHeartbeatFailed({ reason: 'request', cause }),
  });
  if (!response.ok) return yield* new PresenceHeartbeatFailed({ reason: 'status', status: response.status });
  const body: unknown = yield* Effect.tryPromise({
    try: () => response.json(),
    catch: (cause) => new PresenceHeartbeatFailed({ reason: 'response', cause }),
  });
  const parsed = reviewSubmissionPresenceResponseSchemaV1.safeParse(body);
  if (!parsed.success) return yield* new PresenceHeartbeatFailed({ reason: 'response', cause: parsed.error });
  return parsed.data.data.others;
});

/** Whether regaining focus at `now` renews presence: no heartbeat went out within the focus gap. */
function renewsOnFocus(now: number, lastSent: number | undefined): boolean {
  return lastSent === undefined || now - lastSent >= FOCUS_RENEWAL_GAP_MILLISECONDS;
}

/**
 * Keeps the viewer present on a submission until the scope closes: a heartbeat at once, every
 * REVIEW_PRESENCE_HEARTBEAT_SECONDS and when the page regains focus, and a leave when it closes.
 */
function keepPresence(
  submissionId: string,
  showOthers: (others: PresentReviewers) => void,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const pathname = reviewSubmissionPresenceApiPath(submissionId);
    let lastSent: number | undefined;

    // keepalive lets the request outlive a closing page.
    const sendLeave = Effect.tryPromise(() => fetch(pathname, { ...presenceRequest, method: 'DELETE', keepalive: true })).pipe(
      // Presence is advisory: the server stops counting a viewer whose heartbeats stop within
      // REVIEW_PRESENCE_WINDOW_SECONDS, so a lost leave only keeps this viewer listed until then.
      Effect.ignore,
    );
    function leave(): void {
      fork(sendLeave);
    }
    // The first finalizer runs last: the heartbeat has stopped and the listeners are gone.
    yield* Effect.addFinalizer(() => Effect.sync(leave));

    // One heartbeat at a time: a tick or a focus while one is in flight sends none.
    const heartbeat = yield* FiberHandle.make<void, never>();
    const startHeartbeat = yield* FiberHandle.runtime(heartbeat)<never>();
    const renew = Effect.gen(function* () {
      lastSent = yield* Clock.currentTimeMillis;
      showOthers(yield* sendHeartbeat(pathname));
    }).pipe(
      // Presence is advisory: a failed heartbeat keeps the last answer and the next one tries
      // again. Logged below the default level, so an offline page does not repeat it every tick.
      Effect.catchTag('PresenceHeartbeatFailed', (failure) => Effect.logDebug('Review presence heartbeat failed', failure)),
    );
    const renewOnFocus = Effect.gen(function* () {
      if (renewsOnFocus(yield* Clock.currentTimeMillis, lastSent)) yield* renew;
    });

    yield* FiberHandle.run(heartbeat, renew, { onlyIfMissing: true }).pipe(
      Effect.repeat(Schedule.spaced(`${REVIEW_PRESENCE_HEARTBEAT_SECONDS} seconds`)),
      Effect.forkScoped({ startImmediately: true }),
    );
    const onFocus = (): void => {
      if (document.visibilityState === 'visible') startHeartbeat(renewOnFocus, { onlyIfMissing: true });
    };
    yield* listen(window, 'focus', onFocus);
    yield* listen(document, 'visibilitychange', onFocus);
    yield* listen(window, 'pagehide', leave);
    // A heartbeat that dies (a bug, not a failed request) ends presence and reaches the error reporter.
    yield* FiberHandle.join(heartbeat);
  });
}

/**
 * Keeps the viewer's presence on an open, undecided submission: a heartbeat when the page opens,
 * every 30 seconds and when it regains focus, and a leave when it closes. Returns the other
 * reviewers the last heartbeat named. Presence is advisory, so a failed heartbeat keeps the last
 * answer and shows nothing.
 */
export function useReviewSubmissionPresence(
  submissionId: string,
  active: boolean,
): PresentReviewers {
  const [state, setState] = useState<Readonly<{ submissionId: string; others: PresentReviewers }>>({
    submissionId,
    others: [],
  });

  useScopedEffect(() => (active
    ? keepPresence(submissionId, (others) => { setState({ submissionId, others }); })
    : Effect.void), [active, submissionId]);

  return active && state.submissionId === submissionId ? state.others : [];
}

/** Warns that other reviewers have the submission open: only the first decision is recorded. */
export function ReviewPresenceNotice({ others }: Readonly<{ others: PresentReviewers }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  if (others.length === 0) return null;
  const names = others.map((reviewer) => `${reviewer.displayName} @${reviewer.username}`).join(locale === 'zh' ? '、' : ', ');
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
