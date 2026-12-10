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

import { getRelationsSection } from '../../api/relations';
import { draftEditorPath } from '../../routes';
import { useDraftCoordinatorSelector, useDraftSectionSnapshot } from '../../state';
import { authoringDataKeys } from '../../data-keys';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;

/** Mounted only for an enabled character; existing local edits remain authoritative. */
export function CharacterDependencyNotice({ draftId }: Readonly<{ draftId: string }>) {
  const translateCopy = useTranslations(messages);
  const local = useDraftSectionSnapshot<RelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : authoringDataKeys.draftRelations(draftId, revision),
    async () => {
      const relations = await getRelationsSection(draftId);
      if (relations.revision !== revision) {
        throw new WorkshopDataError('decode', translate(messages, 'en', "characterdependencynotice.theDraftVersionForDependencySettingsHasChanged"), 200);
      }
      return relations;
    },
  );
  const relations = local?.value
    ?? (!read.error && !read.isValidating && read.data?.revision === revision ? read.data : undefined);

  if (!local && read.error) {
    return (
      <Notice
        action={(
          <RefreshActionButton
            label={translateCopy("characterdependencynotice.reloadDependencies")}
            // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a failed retry lands in the read's SWR error state, which this view shows, and its request transport reports it
            onClick={() => read.mutate().catch(() => undefined)}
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

  if (!relations || Object.hasOwn(
    relations.dependencies,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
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
      {translateCopy("characterdependencynotice.publishingCharacterEntriesRequiresTheWorkshopCharacterPoolInjection")}</Notice>
  );
}
