'use client';
import { translate } from '@daoyuan/i18n/core';

import useSWR from 'swr';

import type { WorkshopAuthoringEditorRelationsV1 } from '@daoyuan/editor/authoring/domain';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getRelationsSection } from '../../api/relations';
import { useDraftCoordinatorSelector, useDraftSectionSnapshot } from '../../state';
import { authoringDataKeys } from '../../data-keys';
import { messages } from './messages';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;

export function useDraftRelations(draftId: string) {
  const local = useDraftSectionSnapshot<RelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : authoringDataKeys.draftRelations(draftId, revision),
    () => runPromise(Effect.gen(function* () {
      const relations = yield* awaitPort(getRelationsSection(draftId));
      if (relations.revision !== revision) {
        throw new WorkshopDataError('decode', translate(messages, 'en', "replacemententry.theDraftVersionForDependencySettingsHasChanged"), 200);
      }
      return relations;
    })),
  );
  return local?.value ?? (!read.error && !read.isValidating && read.data?.revision === revision ? read.data : undefined);
}
