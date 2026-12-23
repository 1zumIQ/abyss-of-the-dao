'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Effect from 'effect/Effect';
import { reportDefect } from '@daoyuan/effect-kit/defect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useApplauseAuthorizationSource } from '@daoyuan/applause/client/ui-dependencies';
import { WIKI_APPLAUSE_CONSUMER_POLICY_ID, hasConsumerAuthorization } from '@daoyuan/auth/contracts';

/**
 * De-duplicates one embedded or first-party authentication attempt and drops
 * stale results when a trigger is rebound to another character.
 */
export function useApplauseAuthorization(identity: number): {
  authorize: () => boolean | Promise<boolean>;
  busy: boolean;
} {
  const {
    consumerAuthorizations,
    requireConsumer,
    session,
  } = useApplauseAuthorizationSource();
  const identityRef = useRef(identity);
  const attemptRef = useRef(0);
  const promiseRef = useRef<Promise<boolean> | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const invalidate = useCallback(() => {
    attemptRef.current += 1;
    promiseRef.current = undefined;
  }, []);

  const reset = useCallback(() => {
    invalidate();
    setBusy(false);
  }, [invalidate]);

  useLayoutEffect(() => {
    if (identityRef.current === identity) return;
    identityRef.current = identity;
    reset();
  }, [identity, reset]);

  useEffect(() => invalidate, [invalidate]);

  const authorize = useCallback((): boolean | Promise<boolean> => {
    if (session || hasConsumerAuthorization(consumerAuthorizations, WIKI_APPLAUSE_CONSUMER_POLICY_ID)) return true;
    if (promiseRef.current) return promiseRef.current;

    const attempt = attemptRef.current + 1;
    attemptRef.current = attempt;
    const result = requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    if (typeof result === 'boolean') return result;

    setBusy(true);
    // portStep settles asynchronously, so the cleanup always sees `request` assigned.
    const request: Promise<boolean> = runPromise(portStep(() => result).pipe(
      // A refused or abandoned sign-in resolves to false, so a rejection is
      // unexpected: it is raised, and the gesture ends as not authenticated.
      Effect.catch((error) => Effect.sync(() => {
        reportDefect(error);
        return false;
      })),
      Effect.map((authenticated) => attempt === attemptRef.current && authenticated),
      Effect.ensuring(Effect.sync(() => {
        if (attempt !== attemptRef.current || promiseRef.current !== request) return;
        promiseRef.current = undefined;
        setBusy(false);
      })),
    ));
    promiseRef.current = request;
    return request;
  }, [consumerAuthorizations, requireConsumer, session]);

  return { authorize, busy };
}
