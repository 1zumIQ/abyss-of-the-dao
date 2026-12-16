'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { DAOYUAN_CORE_ID } from '@daoyuan/domain/resolution/historical-relations';
import { Button } from '@daoyuan/ui/button';

import type { WorkshopAuthoringEditorRelationsV1 } from '@daoyuan/editor/authoring/domain';

import { useRegistryTargetSearch } from '../data/relations-data';
import { retryRead } from '../data/retry-read';
import { CHARACTER_POOL_DLC_ID } from './retired-component-relations';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;
type RelationKind = keyof RelationsValue;

/**
 * Dependencies most works declare: the card core and the official
 * character-pool DLC, which every work with a participating Character needs.
 * Relations name only core and packages, so there are no component shortcuts.
 */
function getCommonRelations(locale: Locale = DEFAULT_LOCALE) {
  return [
    { kind: 'dependencies', targetId: DAOYUAN_CORE_ID, label: translate(messages, locale, "relationspreview.daoyuanCore") },
    {
      kind: 'dependencies',
      targetId: CHARACTER_POOL_DLC_ID,
      label: translate(messages, locale, "commonRelations.workshopCharacterPool"),
    },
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
    ? search.data?.find((candidate) => candidate.targetId === item.targetId)
    : undefined;
  const available = Boolean(target?.availableVersions.length);
  const oppositeKind = item.kind === 'dependencies' ? 'conflicts' : 'dependencies';
  const added = Object.hasOwn(value[item.kind], item.targetId);
  const opposite = Object.hasOwn(value[oppositeKind], item.targetId);
  const loading = search.isLoading || search.isValidating;
  const unavailable = !loading && !search.error && !available;
  const blocked = !editable || added || opposite;
  const disabled = blocked || loading || !!search.error || !available;
  const descriptionId = `relation-shortcut-${item.targetId}-description`;
  const status = added ? translateCopy("commonrelationshortcut.added")
    : opposite ? translateCopy("commonrelationshortcut.alreadyIn", { value1: String(oppositeKind === 'dependencies' ? translateCopy('relation.dependency') : translateCopy('relation.conflict')) })
      : !editable ? translateCopy("commonrelationshortcut.readOnly")
        : loading ? translateCopy("commonrelationshortcut.loadingVersions")
          : search.error ? translateCopy("commonrelationshortcut.readFailed")
            : unavailable ? translateCopy("commonrelationshortcut.unavailable")
              : translateCopy("commonrelationshortcut.allVersions");
  const description = added ? null
    : opposite ? translateCopy("commonrelationshortcut.alreadyDeclaredAsRemoveTheOriginalDeclarationBeforeChanging", { value1: String(oppositeKind === 'dependencies' ? translateCopy('relation.dependency') : translateCopy('relation.conflict')) })
      : loading ? null
        : search.error ? translateCopy("commonrelationshortcut.thePublicDirectoryCouldNotBeLoadedRetry")
        : unavailable ? translateCopy("commonrelationshortcut.thePublicDirectoryHasNoAvailableVersionsTry")
          : null;

  return (
    <div className="c-relations-shortcut">
      <Button
        aria-describedby={description ? descriptionId : undefined}
        className="c-relations-shortcut__button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) onAdd(item.kind, item.targetId, '*');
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
          onClick={() => { retryRead(() => search.mutate()); }}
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
  const items = getCommonRelations(locale).filter((item) => item.kind === kind);
  if (items.length === 0) return null;
  return (
    <div aria-label={translateCopy("commonrelationshortcuts.commonRelations")} className="c-relations-shortcuts" role="group">
      <p className="c-relations-shortcuts__label">{translateCopy('commonrelationshortcuts.commonDependencies')}</p>
      <div className="c-relations-shortcuts__items">
        {items.map((item) => (
          <CommonRelationShortcut editable={editable} item={item} key={item.targetId} onAdd={onAdd} value={value} />
        ))}
      </div>
    </div>
  );
}
