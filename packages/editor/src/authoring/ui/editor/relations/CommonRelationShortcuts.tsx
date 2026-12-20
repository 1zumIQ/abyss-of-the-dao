'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { DAOYUAN_CORE_ID } from '@daoyuan/domain/resolution/historical-relations';
import { Button } from '@daoyuan/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { Check } from 'lucide-react';

import type { WorkshopAuthoringEditorRelationsV1 } from '@daoyuan/editor/authoring/domain';

import type { AuthoringRelationTarget } from '../../api/relations';
import { useRegistryTargetSearch } from '../data/relations-data';
import { retryRead } from '../data/retry-read';
import { CHARACTER_POOL_DLC_ID, declaredRelationKind } from './retired-component-relations';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;
export type RelationKind = keyof RelationsValue;

type CommonRelation = Readonly<{
  kind: RelationKind;
  targetId: string;
  label: string;
  why: string;
}>;

/**
 * Authors can explicitly require the core or the official pool DLC.
 * Relations name only core and packages, so there are no component shortcuts.
 */
function getCommonRelations(locale: Locale = DEFAULT_LOCALE): readonly CommonRelation[] {
  return [
    {
      kind: 'dependencies',
      targetId: DAOYUAN_CORE_ID,
      label: translate(messages, locale, 'target.daoyuanCore'),
      why: translate(messages, locale, 'shortcut.coreWhy'),
    },
    {
      kind: 'dependencies',
      targetId: CHARACTER_POOL_DLC_ID,
      label: translate(messages, locale, 'target.characterPool'),
      why: translate(messages, locale, 'shortcut.poolWhy'),
    },
  ];
}

function commonRelationName(targetId: string, locale: Locale = DEFAULT_LOCALE): string | undefined {
  return getCommonRelations(locale).find((item) => item.targetId === targetId)?.label;
}

/** A target's name: the core and Workshop Injection are product names in the catalog. */
export function targetLabel(target: AuthoringRelationTarget, locale: Locale = DEFAULT_LOCALE): string {
  if (target.kind === 'core') return translate(messages, locale, 'target.daoyuanCore');
  if (target.targetId === CHARACTER_POOL_DLC_ID) return translate(messages, locale, 'target.workshopInjection');
  return target.latestRelease.displayName;
}

/** Looks a declared target up in the public directory; the exact id match is the only accepted answer. */
export function useRelationTarget(targetId: string) {
  const search = useRegistryTargetSearch(targetId);
  const target = search.normalizedQuery === targetId
    ? search.data?.find((candidate) => candidate.targetId === targetId)
    : undefined;
  return { search, target };
}

/** The name readers know a target by: the shortcut label, the directory name, then the id. */
export function relationTargetName(targetId: string, target: AuthoringRelationTarget | undefined, locale: Locale = DEFAULT_LOCALE): string {
  return commonRelationName(targetId, locale) ?? (target ? targetLabel(target, locale) : targetId);
}

/** {@link relationTargetName} with the target looked up in the public directory. */
export function useRelationTargetName(targetId: string): string {
  const { locale } = useLocale();
  const { target } = useRelationTarget(targetId);
  return relationTargetName(targetId, target, locale);
}

/** The range a new declaration starts with: compatible with the latest version, or every version of a conflict. */
export function initialRelationRange(kind: RelationKind, latest: string | undefined): string | null {
  if (kind === 'conflicts') return '*';
  return latest ? `^${latest}` : null;
}

function CommonRelationShortcut({
  item,
  value,
  editable,
  onAdd,
}: Readonly<{
  item: CommonRelation;
  value: RelationsValue;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { search, target } = useRelationTarget(item.targetId);
  const range = initialRelationRange(item.kind, target?.availableVersions[0]);
  const addedKind = declaredRelationKind(value, item.targetId);
  const added = addedKind !== null;
  const loading = search.isLoading || search.isValidating;
  const unavailable = !loading && !search.error && (!target || range === null);
  const disabled = !editable || added || loading || Boolean(search.error) || unavailable;
  const tip = added
    ? translateCopy(addedKind === 'dependencies' ? 'shortcut.alreadyDependency' : 'shortcut.alreadyConflict', { name: item.label })
    : !editable ? translateCopy('shortcut.readOnly')
      : loading ? translateCopy('shortcut.loading')
        : search.error ? translateCopy('shortcut.failed')
          : unavailable ? translateCopy('shortcut.unavailable')
            : item.why;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A disabled button gets no pointer events, so the wrapper carries the tooltip. */}
          <span className="c-relations-chip-wrap" tabIndex={disabled ? 0 : undefined}>
            <button
              aria-pressed={added}
              className="c-relations-chip"
              disabled={disabled}
              onClick={() => {
                if (!disabled && range !== null) onAdd(item.kind, item.targetId, range);
              }}
              type="button"
            >
              <Check aria-hidden="true" />
              {item.label}
            </button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">{tip}</TooltipContent>
      </Tooltip>
      {editable && !added && (search.error || unavailable) ? (
        <Button
          aria-label={translateCopy('shortcut.retry', { name: item.label })}
          disabled={loading}
          onClick={() => { retryRead(() => search.mutate()); }}
          size="sm"
          type="button"
          variant="ghost"
        >
          {translateCopy('add.retry')}
        </Button>
      ) : null}
    </>
  );
}

/** Common dependencies as chips, whichever kind is being added; a pressed chip is already declared. */
export function CommonRelationShortcuts({
  value,
  editable,
  onAdd,
}: Readonly<{
  value: RelationsValue;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
}>) {
  const { locale } = useLocale();
  return getCommonRelations(locale).map((item) => (
    <CommonRelationShortcut editable={editable} item={item} key={item.targetId} onAdd={onAdd} value={value} />
  ));
}
