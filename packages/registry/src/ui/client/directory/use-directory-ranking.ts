'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import type { registryMessages } from '@daoyuan/registry/messages';

type MessageKey = keyof typeof registryMessages.en;

/** Why waiting cannot complete a download ranking. */
type RankingFailure = 'counts' | 'collection' | 'unlisted';

/** Titles also stand beside the action under a phone page's title, so they stay short. */
const RANKING_FAILURES = {
  counts: { title: 'download_counts_did_not_load', detail: 'the_directory_keeps_its_default_order', action: 'retry_download_counts' },
  collection: { title: 'some_works_did_not_load', detail: 'the_directory_keeps_its_default_order', action: 'retry_loading' },
  unlisted: { title: 'the_list_is_out_of_date', detail: 'refresh_the_page_to_sort_by_downloads', action: 'refresh_page' },
} as const satisfies Record<RankingFailure, Record<'title' | 'detail' | 'action', MessageKey>>;

type RankingReason = Readonly<{ title: MessageKey; detail: MessageKey }>;

/** The download ranking as its controls show it. */
export type DirectoryRanking =
  /** `recovered` follows `blocked` for a moment once the ranking is in effect. */
  | Readonly<{ state: 'settled' | 'loading' | 'recovered' }>
  /** The counts failed while another sort is chosen, so the list itself is in order. */
  | Readonly<{ state: 'unavailable'; reason: RankingReason }>
  /** Chosen, but not in effect. No action when something else on the page owns the recovery. */
  | Readonly<{
    state: 'blocked';
    reason: RankingReason;
    retrying: boolean;
    action: Readonly<{ label: MessageKey; onSelect: () => void }> | null;
  }>;

export function useDirectoryRanking({ chosen, pending, failure, retrying, recoveries }: Readonly<{
  chosen: boolean;
  /** The chosen ranking is not in effect yet. */
  pending: boolean;
  failure: RankingFailure | null;
  retrying: boolean;
  recoveries: Readonly<Record<RankingFailure, (() => void) | undefined>>;
}>): DirectoryRanking {
  // Set by a failure of the chosen ranking until its recovery has been shown.
  const [recovering, setRecovering] = useState(false);
  if (chosen && failure !== null && !recovering) setRecovering(true);
  if (!chosen && recovering) setRecovering(false);
  const recovered = recovering && !pending;

  useScopedEffect(() => (recovered
    ? Effect.sleep('1100 millis').pipe(Effect.andThen(Effect.sync(() => setRecovering(false))))
    : undefined), [recovered]);

  if (failure === null) return { state: pending ? 'loading' : recovered ? 'recovered' : 'settled' };
  const { title, detail, action } = RANKING_FAILURES[failure];
  if (!chosen) return { state: 'unavailable', reason: { title, detail: 'choose_this_sort_to_retry' } };
  const onSelect = recoveries[failure];
  return {
    state: 'blocked',
    reason: { title: retrying ? 'loading_download_counts' : title, detail },
    retrying,
    action: onSelect ? { label: action, onSelect } : null,
  };
}
