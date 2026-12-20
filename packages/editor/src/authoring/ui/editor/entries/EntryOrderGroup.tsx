'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { BookOpen, Braces, GripVertical, Regex, User } from 'lucide-react';
import { useCallback, useMemo, type KeyboardEvent, type ReactNode } from 'react';

import type { WorkshopAuthoringEntryList } from '@daoyuan/editor/authoring/domain';

import { AccessibleSortableItem, AccessibleSortableList } from '@daoyuan/editor/ui/components/sortable-list';
import { useDraftSectionSnapshot } from '../../state';
import { localEntryIssues } from '@daoyuan/editor/ui/local-validation';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import { entryTypeLabel } from './kinds';
import { useReplacementTargetName } from './useReplacementOwner';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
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

/** The type icon of an entry row and the entry header. */
export function EntryTypeIcon({ type }: Readonly<{ type: EntryListItem['type'] }>) {
  if (type === 'worldbook') return <BookOpen aria-hidden="true" />;
  if (type === 'character') return <User aria-hidden="true" />;
  if (type === 'regex') return <Regex aria-hidden="true" />;
  return <Braces aria-hidden="true" />;
}

interface EntryRowsProps {
  /** The Draft whose dependencies pick the owner version a replacement row is named from. */
  draftId: string;
  /** Every entry of this list, in order, to number rows and label drag announcements. */
  allEntries: readonly EntryListItem[];
  contextId: string;
  disabled: boolean;
  /** Keeps entries selectable while their order cannot change. */
  orderingDisabled?: boolean;
  /** Why the grip is disabled, shown as its title. */
  orderingHint: string;
  entries: readonly EntryListItem[];
  /** Shows each entry's position (#n) in its list, for long lists. */
  numbered: boolean;
  selectedEntryId: string | null;
  selection: ReadonlySet<string> | null;
  issueCountFor: (entryId: string) => number;
  issueSummaryFor: (entryId: string) => string | null;
  onMove: (entryId: string, direction: -1 | 1) => void;
  onReorder: (activeId: string, overId: string) => void;
  onSelect: (entryId: string) => void | Promise<void>;
  onToggle: (entryId: string) => void;
}

/** The rows of one ordered list: type icon, name and summary, status, and a grip to reorder. */
export function EntryRows({
  allEntries,
  draftId,
  contextId,
  disabled,
  orderingDisabled = false,
  orderingHint,
  entries,
  numbered,
  selectedEntryId,
  selection,
  issueCountFor,
  issueSummaryFor,
  onMove,
  onReorder,
  onSelect,
  onToggle,
}: EntryRowsProps) {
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
  const reorderDisabled = disabled || orderingDisabled || selection !== null;

  function summary(entry: EntryListItem): string {
    const issue = issueSummaryFor(entry.entryId);
    if (issue) return issue;
    return entry.operation === 'replace' ? entry.target.packageId : entryTypeLabel(entry.type, locale);
  }

  const rows = entries.map((entry) => {
    const index = entryPositions.get(entry.entryId) ?? 0;
    const current = selection === null && selectedEntryId === entry.entryId;
    const checked = selection?.has(entry.entryId) ?? false;
    const label = entryListLabel(entry);
    const number = numbered ? `#${index + 1}` : '';
    const sub = summary(entry);
    const className = ['c-row', current && 'is-current', checked && 'is-checked'].filter(Boolean).join(' ');
    const select = () => {
      if (selection !== null) onToggle(entry.entryId);
      else void onSelect(entry.entryId);
    };
    const mainProps = { entryId: entry.entryId, current, disabled, number, sub, onClick: select };
    const main = entry.operation === 'replace'
      ? <ReplacementRowMain {...mainProps} draftId={draftId} target={entry.target} />
      : <EntryRowMain {...mainProps} label={label} />;
    const lead = selection !== null ? (
      <Checkbox
        aria-label={translateCopy("entryordergroup.select", { value1: label })}
        checked={checked}
        disabled={disabled}
        onCheckedChange={() => onToggle(entry.entryId)}
      />
    ) : <span className="c-row__icon"><EntryTypeIcon type={entry.type} /></span>;
    const issues = entry.operation === 'add' && current
      ? <SelectedEntryIssueCount entryId={entry.entryId} issueCount={issueCountFor(entry.entryId)} />
      : <EntryIssueCount count={issueCountFor(entry.entryId)} />;
    return { entry, className, lead, main, issues, index, label };
  });

  if (selection !== null || reorderDisabled) {
    return (
      <ol className="c-list">
        {rows.map(({ entry, className, lead, main, issues }) => (
          <li key={entry.entryId} className={className}>
            <span className="c-row__lead">{lead}</span>
            {main}
            <RowEnd issues={issues}>
              <button type="button" className="c-row__grip" aria-label={translateCopy("entryordergroup.reorder", { value1: entryListLabel(entry) })} title={orderingHint} disabled>
                <GripVertical aria-hidden="true" />
              </button>
            </RowEnd>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <AccessibleSortableList
      contextId={contextId}
      getItemLabel={getEntrySortLabel}
      items={entries.map((entry) => entry.entryId)}
      onReorder={onReorder}
    >
      <ol className="c-list">
        {rows.map(({ entry, className, lead, main, issues, label }) => (
          <AccessibleSortableItem key={entry.entryId} id={entry.entryId} className={className} disabled={reorderDisabled}>
            {({ attributes, listeners, setActivatorNodeRef }) => (
              <>
                <span className="c-row__lead">{lead}</span>
                {main}
                <RowEnd issues={issues}>
                  <button
                    ref={setActivatorNodeRef}
                    type="button"
                    className="c-row__grip"
                    {...attributes}
                    {...listeners}
                    aria-label={translateCopy("entryordergroup.reorder", { value1: label })}
                    title={orderingHint}
                    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                      // Alt+Up / Alt+Down moves the entry one place without picking it up.
                      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                        event.preventDefault();
                        const id = event.currentTarget.id;
                        onMove(entry.entryId, event.key === 'ArrowUp' ? -1 : 1);
                        window.requestAnimationFrame(() => document.getElementById(id)?.focus());
                        return;
                      }
                      listeners?.onKeyDown?.(event);
                    }}
                    id={`entry-grip-${encodeURIComponent(entry.entryId)}`}
                  >
                    <GripVertical aria-hidden="true" />
                  </button>
                </RowEnd>
              </>
            )}
          </AccessibleSortableItem>
        ))}
      </ol>
    </AccessibleSortableList>
  );
}

type EntryRowMainProps = Readonly<{
  entryId: string;
  current: boolean;
  disabled: boolean;
  number: string;
  sub: string;
  onClick: () => void;
}>;

/** A row's selectable name and summary, with both in full on hover. */
function EntryRowMain({
  entryId,
  label,
  detail,
  current,
  disabled,
  number,
  sub,
  onClick,
}: EntryRowMainProps & Readonly<{ label: string; detail?: string }>) {
  return (
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="c-row__main"
          id={entrySelectionControlId(entryId)}
          aria-label={label}
          aria-current={current ? 'true' : undefined}
          disabled={disabled}
          onClick={onClick}
        >
          <span className="c-row__name">{label}</span>
          <span className="c-row__sub"><span className="c-row__num">{number}</span>{sub}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" align="start" className="c-tip">
        <strong>{label}</strong>
        {detail ? <span>{detail}</span> : null}
        <span>{number ? `${number} · ${sub}` : sub}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A replacement row names its target by the owner's display name once known,
 * and keeps the target's full entry ID on hover.
 */
function ReplacementRowMain({
  draftId,
  target,
  ...props
}: EntryRowMainProps & Readonly<{ draftId: string; target: WorkshopEntryPatchTarget }>) {
  const { locale } = useLocale();
  const name = useReplacementTargetName(draftId, target, locale);
  return name
    ? <EntryRowMain {...props} label={name} detail={target.entryId} />
    : <EntryRowMain {...props} label={target.entryId} />;
}

function RowEnd({ issues, children }: Readonly<{ issues: ReactNode; children: ReactNode }>) {
  return (
    <span className="c-row__end">
      <span className="c-row__status">{issues}</span>
      {children}
    </span>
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
  return count > 0 ? (
    <Badge variant="destructive" title={translateCopy("entryissuecount.pendingIssues", { value1: String(count) })}>
      {count}
    </Badge>
  ) : null;
}
