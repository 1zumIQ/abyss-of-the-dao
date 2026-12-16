'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import useSWR from 'swr';

import type { WorkshopAuthoringEditorRelationsV1 } from '@daoyuan/editor/authoring/domain';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { Notice } from '@daoyuan/ui/notice';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getRelationsSection } from '../../api/relations';
import { draftEditorPath } from '../../routes';
import { useDraftCoordinatorSelector, useDraftSectionSnapshot } from '../../state';
import { authoringDataKeys } from '../../data-keys';
import { retryRead } from '../data/retry-read';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;

/**
 * Mounted only for a Character that takes part in the character pool, or a
 * replacement that turns participation on for its target; existing local
 * edits remain authoritative.
 */
export function useDraftRelations(draftId: string) {
  const local = useDraftSectionSnapshot<RelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : authoringDataKeys.draftRelations(draftId, revision),
    () => runPromise(Effect.gen(function* () {
      const relations = yield* awaitPort(getRelationsSection(draftId));
      if (relations.revision !== revision) {
        throw new WorkshopDataError('decode', translate(messages, 'en', "characterdependencynotice.theDraftVersionForDependencySettingsHasChanged"), 200);
      }
      return relations;
    })),
  );
  const relations = local?.value
    ?? (!read.error && !read.isValidating && read.data?.revision === revision ? read.data : undefined);

  return { local, read, relations };
}

export function CharacterDependencyNotice({ draftId }: Readonly<{ draftId: string }>) {
  const translateCopy = useTranslations(messages);
  const { local, read, relations } = useDraftRelations(draftId);
  if (!local && read.error) {
    return (
      <Notice
        action={(
          <RefreshActionButton
            label={translateCopy("characterdependencynotice.reloadDependencies")}
            onClick={() => { retryRead(() => read.mutate()); }}
            pending={read.isValidating}
            pendingLabel={translateCopy("characterdependencynotice.loading")}
            presentation="label"
          />
        )}
        role="status"
        title={translateCopy("characterdependencynotice.characterPoolDependenciesCouldNotBeConfirmed")}
        tone="warning"
      >
        {translateCopy("characterdependencynotice.dependencySettingsCouldNotBeLoadedRetry")}</Notice>
    );
  }

  // Only a direct dependency on the official character-pool DLC counts: the
  // retired injection component and a transitive path are no substitute.
  if (!relations || Object.hasOwn(
    relations.dependencies,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId,
  )) return null;

  return (
    <Notice
      action={(
        <NavigationLink
          className="c-entries-issues__link"
          href={draftEditorPath(draftId, 'relations')}
        >
          {translateCopy("characterdependencynotice.setCharacterPoolDependency")}</NavigationLink>
      )}
      role="status"
      title={translateCopy("characterdependencynotice.characterPoolDependencyMissing")}
      tone="error"
    >
      {translateCopy("characterdependencynotice.characterPoolDlcRequired")}</Notice>
  );
}
