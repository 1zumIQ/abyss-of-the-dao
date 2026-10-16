'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/entries/messages';


import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import useSWR from 'swr';

import type { WorkshopAuthoringEditorRelationsV1 } from '@/modules/authoring/domain/editor-read-model';
import { workshopDataKeys, WorkshopDataError } from '@/modules/client-data';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import { getRelationsSection } from '../../api/relations';
import { draftEditorPath } from '../../routes';
import { useDraftCoordinatorSelector, useDraftSectionSnapshot } from '../../state';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;

/** Mounted only for an enabled character; existing local edits remain authoritative. */
export function CharacterDependencyNotice({ draftId }: Readonly<{ draftId: string }>) {
  const translateCopy = useTranslations(messages);
  const local = useDraftSectionSnapshot<RelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : workshopDataKeys.draftRelations(draftId, revision),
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
      <WorkshopNotice
        action={(
          <RefreshActionButton
            label={translateCopy("characterdependencynotice.reloadDependencies")}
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
        {translateCopy("characterdependencynotice.dependencySettingsCouldNotBeLoadedRetry")}</WorkshopNotice>
    );
  }

  if (!relations || Object.hasOwn(
    relations.dependencies,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
  )) return null;

  return (
    <WorkshopNotice
      action={(
        <WorkshopNavigationLink
          className="c-entries-issues__link"
          href={draftEditorPath(draftId, 'relations')}
        >
          {translateCopy("characterdependencynotice.setCharacterPoolDependency")}</WorkshopNavigationLink>
      )}
      role="status"
      title={translateCopy("characterdependencynotice.characterPoolDependencyMissing")}
      tone="error"
    >
      {translateCopy("characterdependencynotice.publishingCharacterEntriesRequiresTheWorkshopCharacterPoolInjection")}</WorkshopNotice>
  );
}
