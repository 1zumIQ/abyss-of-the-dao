'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useCallback, useMemo } from 'react';

import type { WorkshopAuthoringEntryList } from '@daoyuan/editor/authoring/domain';

import { AccessibleSortableItem, AccessibleSortableList } from '@daoyuan/editor/ui/components/sortable-list';
import { useDraftSectionSnapshot } from '../../state';
import { localEntryIssues } from '@daoyuan/editor/ui/local-validation';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import { entryTypeLabel } from './kinds';
import {
  isWorkshopEntryResourceReference,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';

export type EntryListItem = WorkshopAuthoringEntryList['entries'][number];

/**
 * The name a list shows for an entry: an addition's own name, or the stable
 * identity of the entry a replacement patches, which has no name of its own.
 */
export function entryListLabel(entry: EntryListItem): string {
  return entry.operation === 'add' ? entry.label : entry.target.entryId;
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
    return entry ? `${entryTypeLabel(entry.type, locale)} ${entryListLabel(entry)}` : translateCopy("entryordergroup.entry");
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
                  aria-label={translateCopy("entryordergroup.select", { value1: entryListLabel(entry) })}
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
                        aria-label={translateCopy("assetstylesworkspace.dragToReorder", { value1: entryListLabel(entry) })}
                        disabled={reorderDisabled}
                      ><GripVertical aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveUp", { value1: entryListLabel(entry) })} disabled={reorderDisabled || typeIndex === 0} onClick={() => onMove(entry.entryId, -1)}><ArrowUp aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveDown", { value1: entryListLabel(entry) })} disabled={reorderDisabled || typeIndex === allEntries.length - 1} onClick={() => onMove(entry.entryId, 1)}><ArrowDown aria-hidden="true" /></Button>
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
  // Only an addition's section holds the entry itself; a replacement's holds
  // its patch and owner version, and its edited form is checked by its editor.
  const entry = useDraftSectionSnapshot<WorkshopDraftAddedEntry | WorkshopEntryResourceReference>(`entry:${entryId}`)?.value;
  // A Regex/script reference has no inline body to check; its content is
  // validated on upload.
  const localIssueCount = useMemo(() => (
    entry && !isWorkshopEntryResourceReference(entry)
      ? localEntryIssues(entry, locale).length
      : 0
  ), [entry, locale]);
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
        <Badge variant="outline" className="c-entries-item__type">{entryTypeLabel(entry.type, locale)}</Badge>
        {selected && entry.operation === 'add' ? <SelectedEntryIssueCount entryId={entry.entryId} issueCount={issueCount} /> : <EntryIssueCount count={issueCount} />}
      </span>
      <strong className="c-entries-item__label" title={entryListLabel(entry)}>{entryListLabel(entry)}</strong>
    </>
  );
}
