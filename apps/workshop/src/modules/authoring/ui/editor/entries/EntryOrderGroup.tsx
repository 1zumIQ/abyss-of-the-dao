import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useCallback } from 'react';

import type { WorkshopAuthoringEntryListV1 } from '@/modules/authoring/domain';
import type { DraftEntryV1 } from '@/modules/content/domain';

import { AccessibleSortableItem, AccessibleSortableList } from '../../components/sortable-list';

export type EntryListItem = WorkshopAuthoringEntryListV1['entries'][number];
export const ENTRY_TYPE_COPY: Readonly<Record<DraftEntryV1['type'], string>> = {
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
};

export function entrySelectionControlId(entryId: string): string {
  return `entry-select-${encodeURIComponent(entryId)}`;
}

interface EntryOrderGroupProps {
  allEntries: readonly EntryListItem[];
  contextId: string;
  disabled: boolean;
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
  const getEntrySortLabel = useCallback((entryId: string) => {
    const entry = allEntries.find((candidate) => candidate.entryId === entryId);
    return entry ? `${ENTRY_TYPE_COPY[entry.type]} ${entry.label}` : '条目';
  }, [allEntries]);
  const titleId = `${contextId}-title`;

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
                  aria-label={`选择 ${entry.label}`}
                  checked={selection.has(entry.entryId)}
                  disabled={disabled}
                  onCheckedChange={() => onToggle(entry.entryId)}
                />
                <FieldLabel htmlFor={`entry-check-${entry.entryId}`} className="c-entries-item">
                  <EntrySummary entry={entry} issueCount={issueCountFor(entry.entryId)} />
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
            const typeIndex = allEntries.findIndex((candidate) => candidate.entryId === entry.entryId);
            const issueCount = issueCountFor(entry.entryId);
            return (
              <AccessibleSortableItem
                key={entry.entryId}
                id={entry.entryId}
                className={selectedEntryId === entry.entryId ? 'is-selected' : undefined}
                disabled={disabled}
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
                      <EntrySummary entry={entry} issueCount={issueCount} />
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
                        aria-label={`拖动排序 ${entry.label}`}
                        disabled={disabled}
                      ><GripVertical aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`上移 ${entry.label}`} disabled={disabled || typeIndex === 0} onClick={() => onMove(entry.entryId, -1)}><ArrowUp aria-hidden="true" /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`下移 ${entry.label}`} disabled={disabled || typeIndex === allEntries.length - 1} onClick={() => onMove(entry.entryId, 1)}><ArrowDown aria-hidden="true" /></Button>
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

function EntrySummary({ entry, issueCount }: Readonly<{ entry: EntryListItem; issueCount: number }>) {
  return (
    <>
      <span className="c-entries-item__meta">
        <Badge variant="outline" className="c-entries-item__type">{ENTRY_TYPE_COPY[entry.type]}</Badge>
        {issueCount > 0 ? (
          <span className="c-entries-item__issues" role="img" aria-label={`${issueCount} 个待处理问题`} />
        ) : null}
      </span>
      <strong className="c-entries-item__label" title={entry.label}>{entry.label}</strong>
    </>
  );
}
