'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import type { registryMessages } from '@daoyuan/registry/messages';

type MessageKey = keyof typeof registryMessages.en;

/** Why a download ranking cannot complete by waiting. */
export type DirectoryRankingFailure = 'counts' | 'collection' | 'unlisted';

/**
 * Copy for each failure, shared by the sort control, the phone status line and the live region. `status` is the
 * short form that fits beside its action under a phone page's title.
 */
export const DIRECTORY_RANKING_FAILURES = {
  counts: {
    title: 'could_not_load_download_counts',
    detail: 'the_directory_keeps_its_default_order',
    status: 'download_counts_failed',
    action: 'retry_download_counts',
  },
  collection: {
    title: 'some_works_could_not_be_loaded',
    detail: 'the_directory_keeps_its_default_order',
    status: 'some_works_did_not_load',
    action: 'retry_download_counts',
  },
  unlisted: {
    title: 'some_works_changed_after_this_page_loaded',
    detail: 'refresh_the_page_to_sort_by_downloads',
    status: 'the_list_is_out_of_date',
    action: 'refresh_page',
  },
} as const satisfies Record<DirectoryRankingFailure, Record<'title' | 'detail' | 'status' | 'action', MessageKey>>;

export interface DirectoryRanking {
  /** `recovered` follows a failure for a moment once the ranking is in effect. */
  state: 'settled' | 'loading' | 'failed' | 'retrying' | 'recovered';
  /** Set while the state is `failed` or `retrying`. */
  failure: DirectoryRankingFailure | null;
  /** Recovers from the failure; absent when another control on the page owns the recovery. */
  onRecover?: () => void;
}

const RECOVERED_MS = 1_100;

/** The download ranking's state as its controls show it. */
export function useDirectoryRanking({ active, pending, failure, retrying, onRecover }: Readonly<{
  /** The directory is sorted by downloads. */
  active: boolean;
  /** The ranking is not in effect yet. */
  pending: boolean;
  failure: DirectoryRankingFailure | null;
  retrying: boolean;
  onRecover?: () => void;
}>): DirectoryRanking {
  // Set from a failure of the chosen ranking until its recovery has been shown.
  const [recovering, setRecovering] = useState(false);
  if (active && failure !== null && !recovering) setRecovering(true);
  if (!active && recovering) setRecovering(false);
  const recovered = active && !pending && recovering;

  useScopedEffect(() => (recovered
    ? Effect.sleep(RECOVERED_MS).pipe(Effect.andThen(Effect.sync(() => setRecovering(false))))
    : undefined), [recovered]);

  if (failure !== null) return { state: retrying ? 'retrying' : 'failed', failure, onRecover };
  return { state: recovered ? 'recovered' : active && pending ? 'loading' : 'settled', failure: null };
}
