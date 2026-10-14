'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/messages';


import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { Button } from '@daoyuan/ui/button';

import type { WorkshopAuthoringEditorRelationsV1 } from '@/modules/authoring/domain';

import { useRegistryTargetSearch } from '../data/relations-data';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;
type RelationKind = keyof RelationsValue;

function getCommonRelations(locale: Locale = DEFAULT_LOCALE) {
  return [
  { kind: 'dependencies', targetId: 'daoyuan.core', label: translate(messages, locale, "relationspreview.daoyuanCore") },
  {
    kind: 'dependencies',
    targetId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
    label: translate(messages, locale, "commonRelations.workshopCharacterPoolInjection"),
  },
  { kind: 'conflicts', targetId: 'daoyuan.regex.core.mvu.statusbar', label: translate(messages, locale, "commonRelations.builtInMvuStatusBar") },
] as const;
}


export function commonRelationName(targetId: string, locale: Locale = DEFAULT_LOCALE): string | undefined {
  return getCommonRelations(locale).find((item) => item.targetId === targetId)?.label;
}

function CommonRelationShortcut({
  item,
  value,
  editable,
  onAdd,
}: Readonly<{
  item: ReturnType<typeof getCommonRelations>[number];
  value: RelationsValue;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
}>) {
  const translateCopy = useTranslations(messages);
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
  const status = added ? translateCopy("commonrelationshortcut.added")
    : opposite ? translateCopy("commonrelationshortcut.alreadyIn", { value1: String(oppositeKind === 'dependencies' ? translateCopy('relation.dependency') : translateCopy('relation.conflict')) })
      : !editable ? translateCopy("commonrelationshortcut.readOnly")
        : loading ? translateCopy("commonrelationshortcut.loadingVersions")
          : search.error ? translateCopy("commonrelationshortcut.readFailed")
            : unavailable ? translateCopy("commonrelationshortcut.unavailable")
              : item.kind === 'conflicts' ? translateCopy("commonrelationshortcut.allVersions") : translateCopy("commonrelationshortcut.latest", { value1: String(version) });
  const description = added ? null
    : opposite ? translateCopy("commonrelationshortcut.alreadyDeclaredAsRemoveTheOriginalDeclarationBeforeChanging", { value1: String(oppositeKind === 'dependencies' ? translateCopy('relation.dependency') : translateCopy('relation.conflict')) })
      : loading ? null
        : search.error ? translateCopy("commonrelationshortcut.thePublicDirectoryCouldNotBeLoadedRetry")
        : unavailable ? translateCopy("commonrelationshortcut.thePublicDirectoryHasNoAvailableComponentVersionsTry")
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
          aria-label={translateCopy("commonrelationshortcut.retryLoading", { value1: String(item.label) })}
          disabled={loading}
          onClick={() => { void search.mutate().catch(() => undefined); }}
          size="sm"
          type="button"
          variant="ghost"
        >
          {translateCopy("commonrelationshortcut.retry")}</Button>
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <div aria-label={translateCopy("commonrelationshortcuts.commonRelations")} className="c-relations-shortcuts" role="group">
      <p className="c-relations-shortcuts__label">{translateCopy("commonrelationshortcuts.common")}{kind === 'dependencies' ? translateCopy("commonrelationshortcuts.dependency") : translateCopy("commonrelationshortcuts.conflict")}</p>
      <div className="c-relations-shortcuts__items">
        {getCommonRelations(locale).filter((item) => item.kind === kind).map((item) => (
          <CommonRelationShortcut editable={editable} item={item} key={item.targetId} onAdd={onAdd} value={value} />
        ))}
      </div>
    </div>
  );
}
