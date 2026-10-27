'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useCallback, useMemo } from 'react';

import type { WorkshopAuthoringEntryListV2 } from '@daoyuan/editor/authoring/domain';
import type { DraftEntryV3 } from '@daoyuan/domain/mod-content';

import { AccessibleSortableItem, AccessibleSortableList } from '@daoyuan/editor/ui/components/sortable-list';
import { useDraftSectionSnapshot } from '../../state';
import { localEntryIssues } from '@daoyuan/editor/ui/local-validation';

export type EntryListItem = WorkshopAuthoringEntryListV2['entries'][number];
export function getEntryTypeCopy(locale: Locale = DEFAULT_LOCALE): Readonly<Record<DraftEntryV3['type'], string>> {
  return {
    worldbook: translate(messages, locale, "entryworkspace.worldbook"),
    character: translate(messages, locale, "entryworkspace.character"),
    regex: 'Regex',
    script: translate(messages, locale, "entryworkspace.script"),
  };
}

export function entrySelectionControlId(entryId: string): string {
  return `entry-select-${encodeURIComponent(entryId)}`;
}

interface EntryOrderGroupProps {
  allEntries: readonly EntryListItem[];
  contextId: string;
  disabled: boolean;
  /** Keeps entries selectable while their order cannot change. */
  orderingDisabled?: boolean;
  entries: readonly EntryListItem[];
  selectedEntryId: string | null;
  selection: ReadonlySet<string> | null;
  title: string;
  issueCountFor: (entryId: string) => number;
  onMove: (entryId: string, direction: -1 | 1) => void;
  onReorder: (activeId: string, overId: string) => void;
  onSelect: (entryId: string) => void | Promise<void>;
  onToggle: (entryId: string) => void;
}

export function EntryOrderGroup({
  allEntries,
  contextId,
  disabled,
  orderingDisabled = false,
  entries,
  selectedEntryId,
  selection,
  title,
  issueCountFor,
  onMove,
  onReorder,
  onSelect,
  onToggle,
}: EntryOrderGroupProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const entryPositions = useMemo(
    () => new Map(allEntries.map((entry, index) => [entry.entryId, index])),
    [allEntries],
  );
  const getEntrySortLabel = useCallback((entryId: string) => {
    const index = entryPositions.get(entryId);
    const entry = index === undefined ? undefined : allEntries[index];
    return entry ? `${getEntryTypeCopy(locale)[entry.type]} ${entry.label}` : translateCopy("entryordergroup.entry");
  }, [allEntries, entryPositions, locale, translateCopy]);
  const titleId = `${contextId}-title`;
  const reorderDisabled = disabled || orderingDisabled;

  if (selection !== null) {
    return (
      <section className="c-entries-order-group" aria-labelledby={titleId}>
        <h3 id={titleId}>{title}</h3>
        <ul className="c-entries-list">
          {entries.map((entry) => (
            <li key={entry.entryId} className={selection.has(entry.entryId) ? 'is-selected' : undefined}>
              <Field orientation="horizontal" className="c-entries-item__selection">
                <Checkbox
                  id={`entry-check-${entry.entryId}`}
                  aria-label={translateCopy("entryordergroup.select", { value1: String(entry.label) })}
                  checked={selection.has(entry.entryId)}
                  disabled={disabled}
                  onCheckedChange={() => onToggle(entry.entryId)}
                />
                <FieldLabel htmlFor={`entry-check-${entry.entryId}`} className="c-entries-item">
                  <EntrySummary entry={entry} issueCount={issueCountFor(entry.entryId)} selected={false} />
                </FieldLabel>
              </Field>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="c-entries-order-group" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      <AccessibleSortableList
        contextId={contextId}
        getItemLabel={getEntrySortLabel}
        items={entries.map((entry) => entry.entryId)}
        onReorder={onReorder}
      >
        <ol className="c-entries-list">
          {entries.map((entry) => {
            const typeIndex = entryPositions.get(entry.entryId);
            const issueCount = issueCountFor(entry.entryId);
            return (
              <AccessibleSortableItem
                key={entry.entryId}
                id={entry.entryId}
                className={selectedEntryId === entry.entryId ? 'is-selected' : undefined}
                disabled={reorderDisabled}
              >
                {({ attributes, listeners, setActivatorNodeRef }) => (
                  <>
                    <button
                      aria-pressed={selectedEntryId === entry.entryId}
                      className="c-entries-item"
                      disabled={disabled}
                      id={entrySelectionControlId(entry.entryId)}
                      onClick={() => void onSelect(entry.entryId)}
                      type="button"
                    >
                      <EntrySummary entry={entry} issueCount={issueCount} selected={selectedEntryId === entry.entryId} />
                    </button>
                    <div className="c-entries-item__controls">
                      <Button
                        ref={setActivatorNodeRef}
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="c-entries-item__handle"
                        {...attributes}
                        {...listeners}
                        aria-label={translateCopy("assetstylesworkspace.dragToReorder", { value1: String(entry.label) })}
                        disabled={reorderDisabled}
                      ><GripVertical aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveUp", { value1: String(entry.label) })} disabled={reorderDisabled || typeIndex === 0} onClick={() => onMove(entry.entryId, -1)}><ArrowUp aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveDown", { value1: String(entry.label) })} disabled={reorderDisabled || typeIndex === allEntries.length - 1} onClick={() => onMove(entry.entryId, 1)}><ArrowDown aria-hidden="true" /></Button>
                    </div>
                  </>
                )}
              </AccessibleSortableItem>
            );
          })}
        </ol>
      </AccessibleSortableList>
    </section>
  );
}

function SelectedEntryIssueCount({ entryId, issueCount }: Readonly<{ entryId: string; issueCount: number }>) {
  const { locale } = useLocale();
  const entry = useDraftSectionSnapshot<DraftEntryV3>(`entry:${entryId}`)?.value;
  const localIssueCount = useMemo(() => entry ? localEntryIssues(entry, locale).length : 0, [entry, locale]);
  return <EntryIssueCount count={issueCount + localIssueCount} />;
}

function EntryIssueCount({ count }: Readonly<{ count: number }>) {
  const translateCopy = useTranslations(messages);
  return count > 0 ? <span className="c-entries-item__issues" role="img" aria-label={translateCopy("entryissuecount.pendingIssues", { value1: String(count) })} /> : null;
}

function EntrySummary({ entry, issueCount, selected }: Readonly<{
  entry: EntryListItem;
  issueCount: number;
  selected: boolean;
}>) {
  const { locale } = useLocale();
  return (
    <>
      <span className="c-entries-item__meta">
        <Badge variant="outline" className="c-entries-item__type">{getEntryTypeCopy(locale)[entry.type]}</Badge>
        {selected ? <SelectedEntryIssueCount entryId={entry.entryId} issueCount={issueCount} /> : <EntryIssueCount count={issueCount} />}
      </span>
      <strong className="c-entries-item__label" title={entry.label}>{entry.label}</strong>
    </>
  );
}
