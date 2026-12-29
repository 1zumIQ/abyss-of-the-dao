'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useSWRConfig } from 'swr';
import * as Effect from 'effect/Effect';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import type { RetractNotificationsCommand } from '@daoyuan/notifications/contracts';
import { failWithRaisedDefects, runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { useAdministrationNumberFormat } from './administration-list';
import { NotificationAdministrationClientError, declareClientFailure } from './client';
import { useNotificationAdministration } from './host';
import { accessFailureOf, type AccessFailure } from './list-state';
import { messages } from './messages';

/** A retraction repeats until nothing it selects remains, within a bound against a runaway loop. */
const RETRACT_ROUNDS = 100;

/** Keep tab counts and an edited message in step without refetching the closing form or drawer. */
export function useRefreshNotificationLists(): (editedId?: string) => Promise<unknown> {
  const { mutate } = useSWRConfig();
  return useCallback(
    (editedId?: string) => mutate((key) => Array.isArray(key) && key[0] === 'notification-administration'
      && (key[1] === 'announcements' || key[1] === 'messages' || key[1] === 'senders'
        || (key[1] === 'detail' && key[2] === editedId))),
    [mutate],
  );
}

type Retraction = Readonly<{
  target: RetractNotificationsCommand['target'];
  heading: string;
  /** What the target holds, before the warning every retraction carries. */
  description?: string;
}>;

/** One confirmed retraction at a time: the question, its progress, its failure and what it removed. */
export function useRetraction({ onAccessFailure, onRetracted }: Readonly<{
  onAccessFailure(failure: AccessFailure): void;
  /** Everything selected is gone; the list drops what it still shows of it. */
  onRetracted?(): void;
}>) {
  const { client } = useNotificationAdministration();
  const refreshLists = useRefreshNotificationLists();
  const [asked, setAsked] = useState<Retraction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [retracted, setRetracted] = useState<number | null>(null);

  function ask(retraction: Retraction) {
    setError(null);
    setRetracted(null);
    setAsked(retraction);
  }

  function run() {
    return runPromise(Effect.gen(function* () {
      if (!asked || busy) return;
      setBusy(true);
      setError(null);
      let total = 0;
      yield* Effect.gen(function* () {
        for (let round = 0; round < RETRACT_ROUNDS; round += 1) {
          const result = yield* portStep(() => client.retractNotifications({ target: asked.target }), declareClientFailure);
          total += result.retracted;
          if (!result.remaining) break;
        }
        setAsked(null);
        onRetracted?.();
        setRetracted(total);
        void refreshLists();
      }).pipe(
        failWithRaisedDefects,
        Effect.catch((failure) => Effect.sync(() => {
          const refused = accessFailureOf(failure);
          if (refused) onAccessFailure(refused);
          else setError(failure);
          // Earlier rounds removed messages the lists still show.
          if (total > 0) void refreshLists();
        })),
        Effect.ensuring(Effect.sync(() => { setBusy(false); })),
      );
    }));
  }

  return { asked, busy, error, retracted, ask, run, cancel: () => setAsked(null) };
}

type RetractionState = ReturnType<typeof useRetraction>;

/** Announces how many notifications the last retraction removed. */
export function RetractedNotice({ retracted }: Pick<RetractionState, 'retracted'>): ReactNode {
  const copy = useTranslations(messages);
  const number = useAdministrationNumberFormat();
  return retracted === null ? null
    : <p className="c-workshop-notice" data-tone="success" role="status">{retracted === 1 ? copy('retractedOne') : copy('retracted', { count: number(retracted) })}</p>;
}

/** Confirms a retraction; an unconfirmed failure says so, because some messages may be gone. */
export function RetractionDialog({ retraction }: Readonly<{ retraction: RetractionState }>) {
  const copy = useTranslations(messages);
  const { host: { FailureDetails } } = useNotificationAdministration();
  const { asked, busy, cancel, error, run } = retraction;
  const failure = error instanceof NotificationAdministrationClientError ? error : null;
  return <Dialog open={asked !== null} onOpenChange={(open) => { if (!open && !busy) cancel(); }}>
    <DialogContent className="c-notification-management__dialog" showCloseButton={!busy}>
      <DialogTitle>{asked?.heading}</DialogTitle>
      <DialogDescription>{asked?.description ? `${asked.description} ` : ''}{copy('retractDescription')}</DialogDescription>
      {error ? <p className="c-feedback-text" data-tone="error" role="alert">{copy(failure?.outcomeUnknown ? 'retractUnconfirmed' : 'retractFailed')}</p> : null}
      {failure ? <FailureDetails failure={failure} /> : null}
      <div className="c-notification-management__actions">
        <Button variant="outline" disabled={busy} onClick={cancel}>{copy('cancel')}</Button>
        <Button variant="destructive" disabled={busy} onClick={() => { void run(); }}>{copy(busy ? 'retracting' : 'retract')}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
