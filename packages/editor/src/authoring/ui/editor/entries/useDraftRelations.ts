'use client';
import { translate } from '@daoyuan/i18n/core';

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
  );
  const error: unknown = local ? undefined : read.error;
  return {
    /** Undefined until the declarations of the current revision are known. */
    relations: local?.value ?? (!error && !read.isValidating && read.data?.revision === revision ? read.data : undefined),
    error,
    mutate: read.mutate,
  };
}
