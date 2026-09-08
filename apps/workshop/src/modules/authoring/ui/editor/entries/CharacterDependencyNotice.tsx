'use client';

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
  const local = useDraftSectionSnapshot<RelationsValue>('relations');
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const read = useSWR(
    local ? null : workshopDataKeys.draftRelations(draftId, revision),
    async () => {
      const relations = await getRelationsSection(draftId);
      if (relations.revision !== revision) {
        throw new WorkshopDataError('decode', '依赖设置对应的草稿版本已变化', 200);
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
            label="重新读取依赖"
            onClick={() => read.mutate().catch(() => undefined)}
            pending={read.isValidating}
            pendingLabel="读取中…"
            presentation="label"
          />
        )}
        role="status"
        title="暂时无法确认角色池依赖"
        tone="warning"
      >
        依赖设置读取失败，请重试后再确认是否需要添加组件。
      </WorkshopNotice>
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
          设置角色池依赖
        </WorkshopNavigationLink>
      )}
      role="status"
      title="缺少角色池依赖"
      tone="error"
    >
      当前草稿尚未声明「Workshop 角色池注入」依赖。要发布启用的角色条目，请添加该组件并选择适用版本或版本范围。
    </WorkshopNotice>
  );
}
