'use client';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { Button } from '@daoyuan/ui/button';

import type { WorkshopAuthoringEditorRelationsV1 } from '@/modules/authoring/domain';

import { useRegistryTargetSearch } from '../data/relations-data';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;
type RelationKind = keyof RelationsValue;

const COMMON_RELATIONS = [
  { kind: 'dependencies', targetId: 'daoyuan.core', label: '道渊核心' },
  {
    kind: 'dependencies',
    targetId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
    label: 'Workshop 角色池注入',
  },
  { kind: 'conflicts', targetId: 'daoyuan.regex.core.mvu.statusbar', label: '自带 MVU 状态栏' },
] as const;

export function commonRelationName(targetId: string): string | undefined {
  return COMMON_RELATIONS.find((item) => item.targetId === targetId)?.label;
}

function CommonRelationShortcut({
  item,
  value,
  editable,
  onAdd,
}: Readonly<{
  item: (typeof COMMON_RELATIONS)[number];
  value: RelationsValue;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
}>) {
  const search = useRegistryTargetSearch(item.targetId);
  const target = search.normalizedQuery === item.targetId
    ? search.data?.find((candidate) => candidate.kind === 'component' && candidate.targetId === item.targetId)
    : undefined;
  const version = target?.availableVersions[0];
  const oppositeKind = item.kind === 'dependencies' ? 'conflicts' : 'dependencies';
  const added = Object.hasOwn(value[item.kind], item.targetId);
  const opposite = Object.hasOwn(value[oppositeKind], item.targetId);
  const loading = search.isLoading || search.isValidating;
  const unavailable = !loading && !search.error && !version;
  const blocked = !editable || added || opposite;
  const disabled = blocked || loading || !!search.error || !version;
  const descriptionId = `relation-shortcut-${item.targetId}-description`;
  const range = item.kind === 'conflicts' ? '*' : `^${version}`;
  const status = added ? '已添加'
    : opposite ? `已在${oppositeKind === 'dependencies' ? '依赖' : '冲突'}中`
      : !editable ? '只读'
        : loading ? '读取版本…'
          : search.error ? '读取失败'
            : unavailable ? '暂不可用'
              : item.kind === 'conflicts' ? '全部版本' : `最新 ${version}`;
  const description = added ? null
    : opposite ? `已声明为${oppositeKind === 'dependencies' ? '依赖' : '冲突'}；如需调整，请先移除原声明。`
      : loading ? null
        : search.error ? '暂时无法读取公开目录，请重试。'
        : unavailable ? '公开目录中暂无可用的组件版本，请稍后重试。'
          : null;

  return (
    <div className="c-relations-shortcut">
      <Button
        aria-describedby={description ? descriptionId : undefined}
        className="c-relations-shortcut__button"
        disabled={disabled}
        onClick={() => {
          if (!disabled && range) onAdd(item.kind, item.targetId, range);
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        <span>{item.label}</span>
        <span className="c-relations-shortcut__status">{status}</span>
      </Button>
      {description ? (
        <p className="c-relations-shortcut__description" id={descriptionId}>{description}</p>
      ) : null}
      {!blocked && (search.error || unavailable) ? (
        <Button
          aria-label={`重试读取${item.label}`}
          disabled={loading}
          onClick={() => { void search.mutate().catch(() => undefined); }}
          size="sm"
          type="button"
          variant="ghost"
        >
          重试
        </Button>
      ) : null}
    </div>
  );
}

export function CommonRelationShortcuts({
  kind,
  value,
  editable,
  onAdd,
}: Readonly<{
  kind: RelationKind;
  value: RelationsValue;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
}>) {
  return (
    <div aria-label="常用关系" className="c-relations-shortcuts" role="group">
      <p className="c-relations-shortcuts__label">常用{kind === 'dependencies' ? '依赖' : '冲突'}</p>
      <div className="c-relations-shortcuts__items">
        {COMMON_RELATIONS.filter((item) => item.kind === kind).map((item) => (
          <CommonRelationShortcut editable={editable} item={item} key={item.targetId} onAdd={onAdd} value={value} />
        ))}
      </div>
    </div>
  );
}
