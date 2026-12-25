'use client';
import { translate } from '@daoyuan/i18n/core';

import { useState } from 'react';
import useSWR from 'swr';

import type { AuthoringDraftRelationsValue } from '@daoyuan/domain/mod-content/draft';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getRelationsSection } from '../../api/relations';
import { authoring } from '../../api/request';
import { useDraftCoordinatorSelector, useDraftSectionSnapshot } from '../../state';
import { authoringDataKeys } from '../../data-keys';
import { messages } from './messages';

export function useDraftRelations(draftId: string) {
  const local = useDraftSectionSnapshot<AuthoringDraftRelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : authoringDataKeys.draftRelations(draftId, revision),
    () => runPromise(Effect.gen(function* () {
      const relations = yield* awaitPort(getRelationsSection(draftId));
      if (relations.revision !== revision) {
        return yield* Effect.fail(workshopDataMismatch(translate(messages, 'en', "replacemententry.theDraftVersionForDependencySettingsHasChanged"), authoring('get_editor_relations')));
      }
      return relations;
    })),
    { keepPreviousData: true },
  );
  const error: unknown = local ? undefined : read.error;
  // SWR keeps an error under one revision's key, and every save starts a new
  // key. Remember the failure, so that the next read does not pass for the first.
  const [failedDraftId, setFailedDraftId] = useState<string>();
  if (error && failedDraftId !== draftId) setFailedDraftId(draftId);
  const lastRelations = local?.value ?? (read.data?.draftId === draftId ? read.data : undefined);
  return {
    /**
     * The last declarations read, whatever revision they belong to: enough to
     * show something that must not jump while they are read again. Undefined
     * until a read succeeds.
     */
    lastRelations,
    /** Whether no read has succeeded or failed yet. */
    awaitingFirstRead: lastRelations === undefined && failedDraftId !== draftId,
    /** Undefined until the declarations of the current revision are known; notices and writes use these. */
    relations: local?.value ?? (!error && !read.isValidating && read.data?.revision === revision ? read.data : undefined),
    error,
    mutate: read.mutate,
  };
}
