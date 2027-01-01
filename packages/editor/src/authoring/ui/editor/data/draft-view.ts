'use client';
import useSWR from 'swr';
import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { shouldWithdrawWorkshopData, workshopDataMismatch } from '@daoyuan/workshop-client/data';

import { authoring } from '../../api/request';

/**
 * Reads one derived view of the saved Draft at the page's revision, or nothing
 * while that is null. A saved revision never changes, so focus reads nothing
 * again; an answer about another revision is a failed read.
 */
export function useDraftView<View extends Readonly<{ revision: number }>>(
  operation: string,
  revision: number | null,
  keyAt: (revision: number) => readonly unknown[],
  read: () => Promise<View>,
) {
  const state = useSWR(
    revision === null ? null : keyAt(revision),
    () => runPromise(Effect.gen(function* () {
      const view = yield* awaitPort(read());
      if (view.revision === revision) return view;
      return yield* Effect.fail(workshopDataMismatch('The draft was saved after this view was read. Refresh it.', authoring(operation)));
    })),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  );
  const error: unknown = state.error;
  return {
    ...state,
    error,
    data: shouldWithdrawWorkshopData(error) ? undefined : state.data,
  };
}
