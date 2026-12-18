'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import type { MessageParameters } from '@daoyuan/i18n/core';
import { messages } from './messages';
import { useRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';


import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Textarea } from '@daoyuan/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@daoyuan/ui/collapsible';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, Import, ListChecks, ListFilter, PenSquare, Plus, Search, Trash2, X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import type {
  EditorNavigationState,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryList,
  WorkshopAuthoringEntryReadModel,
} from '@daoyuan/editor/authoring/domain';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderGroup,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';

import {
  moveByOffset,
  reorderByIdentity,
} from '@daoyuan/editor/ui/components/sortable-list';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import {
  createEntry,
  deleteEntries,
  disableEntryRecursion,
  getEntry,
  getEntryList,
  reorderEntries,
} from '../../api/entries';
import { presentAuthoringFailureNotice, presentDraftSaveMessage, workshopAuthoringFailureDetails } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftScriptEditingEnabled,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import {
  entryRegionIdForPointer,
  focusEditorElement,
} from '../navigation';
import { useEntryImageUpload } from './use-entry-image-upload';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { EntryEditor } from './EntryEditor';
import { ReplacementPickerDialog, type ReplacementPick } from './ReplacementPickerDialog';
import { editorEntryForm, entryOrderGroupTitle, entryTypeLabel } from './kinds';
import { Segmented } from './kinds/field-ui';
import { importTavernEntries, type TavernImportFailure } from './entry-import';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import {
  byOrdering, entryCollectionValue, entryOrdersEqual, groupEntries, orderedEntryItems, type EntryCollectionValue,
} from './entry-collection';
import { EntryRows, EntryTypeIcon, entryListLabel, entrySelectionControlId, type EntryListItem } from './EntryOrderGroup';
import {
  TavernJsonImportDialog,
  type TavernJsonImportCommitInput,
} from './TavernJsonImportDialog';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
  type WorkshopDraftEntry,
} from '@daoyuan/domain/entry-content';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';


type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en; operation: string }>
  | Readonly<{ messageKey: keyof typeof messages.en }>;

type EntryType = WorkshopDraftEntry['type'];


/** Write the selected entry to the ?entry= deep link by replacing history. Direct replaceState remains compatible with the Workshop history tracker's wrapper and markers. */
function replaceEntryUrlParam(entryId: string | null): void {
  const url = new URL(window.location.href);
  if (entryId) url.searchParams.set('entry', entryId);
  else url.searchParams.delete('entry');
  // After switching entries, deep-link focus parameters for the previous entry no longer apply.
  url.searchParams.delete('focus');
  url.searchParams.delete('line');
  url.searchParams.delete('column');
  window.history.replaceState(window.history.state, '', url);
}

export interface EntryWorkspaceProps {
  assets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  initialEntry: WorkshopAuthoringEntryReadModel | null;
  initialList: WorkshopAuthoringEntryList;
  navigation?: Pick<EditorNavigationState, 'entryId' | 'focusPointer' | 'textPosition'>;
}

export function EntryWorkspace({ assets, editable, initialEntry, initialList, navigation }: EntryWorkspaceProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const coordinator = useDraftCoordinator();
  const scriptEditingEnabled = useDraftScriptEditingEnabled();
  const { assetController, uploadEntryImage } = useEntryImageUpload(assets);
  const listAdapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getEntryList(initialList.draftId));
      return { revision: loaded.revision, value: entryCollectionValue(loaded.entries) };
    })),
    save: (value: EntryCollectionValue, expectedRevision: number) => reorderEntries({
      draftId: initialList.draftId,
      expectedRevision,
      ...byOrdering((key) => value[key]),
    }),
    // This section owns ordering. Entry labels/types can legitimately refresh
    // through an adjacent entry document without changing reorder semantics.
    equal: entryOrdersEqual,
  }), [initialList.draftId]);
  const listController = useDraftSection<EntryCollectionValue>('entries', {
    revision: initialList.revision,
    value: useMemo(() => entryCollectionValue(initialList.entries), [initialList.entries]),
  }, listAdapter);
  useDraftWebMcpStructuralAnchor('entries');
  useAutosave(listController);
  const [selected, setSelected] = useState(initialEntry);
  const [initialOwnerVersion, setInitialOwnerVersion] = useState<string>();
  const [loading, setLoading] = useState(false);
  // Section links are plain routes, so the browser's filters are remembered per draft for the page's life.
  const [browserFilters, setBrowserFilters] = useRememberedState<Readonly<{ type: 'all' | EntryType; query: string }>>(
    `entry-browser-filters:${initialList.draftId}`,
    { type: 'all', query: '' },
  );
  const { type: filter, query } = browserFilters;
  const [newType, setNewType] = useState<EntryType>('worldbook');
  const [composerOpen, setComposerOpen] = useState(false);
  // Order: the entries in the order Tavern reads them. Grouped: folded by type, for long lists.
  const [view, setView] = useRememberedState<'order' | 'grouped'>(`entry-browser-view:${initialList.draftId}`, 'order');
  const [openFolds, setOpenFolds] = useState<ReadonlySet<string>>(new Set());
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // "/" focuses the entry search from anywhere outside a text field.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  const [newLabel, setNewLabel] = useState('');
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = presentAuthoringFailureNotice(message, messages, locale);
  const [notice, setNotice] = useState<Readonly<{
    kind: 'import' | 'delete' | 'recursion';
    messageKey: keyof typeof messages.en;
    parameters?: MessageParameters;
  }> | null>(null);
  const messageDetails = message !== null && 'error' in message
    ? workshopAuthoringFailureDetails(message.error, message.operation)
    : null;
  const renderedNotice = notice ? translateCopy(notice.messageKey, notice.parameters) : null;
  const [creating, setCreating] = useState(false);
  const [closingRecursion, setClosingRecursion] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [creatingReplacement, setCreatingReplacement] = useState(false);
  const [entryListStale, setEntryListStale] = useState(false);
  const [entryCollectionMutationPending, setEntryCollectionMutationPending] = useState(false);
  const [batchSelection, setBatchSelection] = useState<ReadonlySet<string> | null>(null);
  const [batchPending, setBatchPending] = useState<'select' | 'delete' | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const batchButtonRef = useRef<HTMLButtonElement>(null);
  const batchDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const entryRequestSequence = useRef(0);
  const pendingListFocusRef = useRef<string | null>(null);
  const listValue = listController.snapshot.value;
  const assetItems = assetController.snapshot.value;
  const entries = useMemo(() => orderedEntryItems(listValue), [listValue]);
  const entriesByOrder = useMemo(() => groupEntries(entries), [entries]);
  const entryAreaIssues = useAuthoringFieldIssues({ area: 'entries' });
  const authoritativeIssueCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of entryAreaIssues) {
      if (issue.locator.target.kind === 'entry') {
        const { entryId } = issue.locator.target;
        counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
      }
    }
    return counts;
  }, [entryAreaIssues]);
  const issueSummaries = useMemo(() => {
    const summaries = new Map<string, string>();
    for (const issue of entryAreaIssues) {
      if (issue.locator.target.kind === 'entry' && !summaries.has(issue.locator.target.entryId)) {
        summaries.set(issue.locator.target.entryId, issue.message);
      }
    }
    return summaries;
  }, [entryAreaIssues]);
  const issueSummaryFor = useCallback((entryId: string) => issueSummaries.get(entryId) ?? null, [issueSummaries]);
  const issueCountFor = useCallback((entryId: string) => (
    authoritativeIssueCounts.get(entryId) ?? 0
  ), [authoritativeIssueCounts]);
  const visibleEntries = useMemo(() => {
    if (filter === 'all' && !query && !onlyIssues && !onlyChanges) return entries;
    const normalizedQuery = query.toLocaleLowerCase('zh-CN');
    return entries.filter((entry) => (
      (filter === 'all' || entry.type === filter)
      && (!onlyIssues || authoritativeIssueCounts.has(entry.entryId))
      && (!onlyChanges || entry.operation === 'replace')
      && (entryListLabel(entry).toLocaleLowerCase('zh-CN').includes(normalizedQuery)
        || (entry.operation === 'replace' && entry.target.packageId.toLocaleLowerCase('zh-CN').includes(normalizedQuery)))
    ));
  }, [authoritativeIssueCounts, entries, filter, onlyChanges, onlyIssues, query]);
  const visibleByOrder = useMemo(() => visibleEntries === entries ? entriesByOrder : groupEntries(visibleEntries),
    [entries, entriesByOrder, visibleEntries]);
  const visibleEntriesRef = useRef(visibleEntries);
  const mutationEntriesRef = useRef<typeof visibleEntries | null>(null);
  useLayoutEffect(() => {
    visibleEntriesRef.current = visibleEntries;
  }, [visibleEntries]);
  const handleCollectionMutationPending = useCallback((pending: boolean) => {
    // Deletion reloads the collection before its completion callback. Keep the
    // prior visible order so focus still advances from the removed entry.
    mutationEntriesRef.current = pending ? visibleEntriesRef.current : null;
    setEntryCollectionMutationPending(pending);
  }, []);
  const filterActive = filter !== 'all' || query !== '' || onlyIssues || onlyChanges;
  const collectionDisabled = !editable
    || entryListStale
    || creating
    || importing
    || batchPending !== null
    || entryCollectionMutationPending;
  const batchMode = batchSelection !== null;
  const batchDisabled = collectionDisabled || listController.snapshot.state === 'conflict';
  const orderingDisabled = collectionDisabled || batchMode;
  const selectedBatchIds = visibleEntries
    .filter((entry) => batchSelection?.has(entry.entryId))
    .map((entry) => entry.entryId);

  useEffect(() => {
    const targetId = pendingListFocusRef.current;
    if (selected !== null || loading || targetId === null) return;
    pendingListFocusRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId)
        ?? searchRef.current;
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entries, loading, selected]);


  useEffect(() => {
    if (navigation?.entryId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      focusEditorElement(entryRegionIdForPointer(navigation?.focusPointer ?? null));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [navigation?.entryId, navigation?.focusPointer]);

  const flushSelected = useCallback(() => runPromise(Effect.gen(function* () {
    if (!selected) return;
    const sectionId = `entry:${selected.entryId}`;
    const snapshot = coordinator.getSnapshot().sections[sectionId];
    if (snapshot && snapshot.generation !== snapshot.savedGeneration) yield* awaitPort(coordinator.flush(sectionId));
  })), [coordinator, selected]);

  function selectEntry(entryId: string, ownerVersion?: string) {
    return runPromise(Effect.gen(function* () {
      if (entryId === selected?.entryId) {
        document.getElementById('entry-editor-title')?.focus({ preventScroll: true });
        return;
      }
      const requestSequence = ++entryRequestSequence.current;
      return yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        if (requestSequence !== entryRequestSequence.current) return;
        // Unmount the previous entry immediately to prevent further edits to it.
        setSelected(null);
        setLoading(true);
        setMessage(null);
        let nextEntry: WorkshopAuthoringEntryReadModel;
        let revisionBeforeRead: number;
        do {
          revisionBeforeRead = coordinator.getSnapshot().revision;
          nextEntry = yield* awaitPort(getEntry(initialList.draftId, entryId));
          if (requestSequence !== entryRequestSequence.current) return;
          // A save from this tab can commit while the read is in flight. Read
          // again instead of mounting content older than that acknowledged
          // revision; a read already older when it started still meets the
          // coordinator's conflict check.
        } while (
          nextEntry.revision >= revisionBeforeRead
          && nextEntry.revision < coordinator.getSnapshot().revision
        );
        setInitialOwnerVersion(ownerVersion);
        setSelected(nextEntry);
        replaceEntryUrlParam(entryId);
        window.requestAnimationFrame(() => {
          document.getElementById('entry-editor-title')?.focus({ preventScroll: true });
        });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (requestSequence === entryRequestSequence.current) {
            setMessage({ error, fallbackKey: "entryworkspace.theEntryCouldNotBeLoaded", operation: 'read_draft_entry' });
          }
        })),
        Effect.ensuring(Effect.sync(() => {
          if (requestSequence === entryRequestSequence.current) setLoading(false);
        })),
      );
    }));
  }

  function addEntry() {
    return runPromise(Effect.gen(function* () {
      if (isWorkshopEntryResourceKind(newType)) {
        // A Regex/script entry is created from an uploaded resource.
        setMessage(null);
        setNotice(null);
        setImportOpen(true);
        return;
      }
      if (!newLabel || orderingDisabled) return;
      setMessage(null);
      setCreating(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        let createdId = '';
        yield* awaitPort(listController.structural('create_draft_entry', (expectedRevision) => runPromise(Effect.gen(function* () {
          const created = yield* awaitPort(createEntry({
            draftId: initialList.draftId,
            expectedRevision,
            type: newType,
            label: newLabel,
          }));
          createdId = created.entryId;
          return created;
        }))));
        setNewLabel('');
        setComposerOpen(false);
        if (createdId) yield* awaitPort(selectEntry(createdId));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "entryworkspace.theEntryCouldNotBeCreated", operation: 'create_draft_entry' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setCreating(false);
        })),
      );
    }));
  }

  /**
   * Adds a replacement of the chosen entry with no changes yet; its editor
   * opens the exact original, where the author's edits become its patch.
   */
  function createReplacementEntry(pick: ReplacementPick): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (creatingReplacement || orderingDisabled) return;
      setMessage(null);
      setNotice(null);
      setCreatingReplacement(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        let createdId = '';
        yield* awaitPort(listController.structural('create_draft_replacement', (expectedRevision) => runPromise(Effect.gen(function* () {
          const created = yield* awaitPort(createEntry({
            draftId: initialList.draftId,
            expectedRevision,
            ownerVersion: pick.ownerVersion,
            entry: { type: pick.type, operation: 'replace', target: pick.target, patch: [] },
          }));
          createdId = created.entryId;
          return created;
        }))));
        setReplaceOpen(false);
        if (createdId) yield* awaitPort(selectEntry(createdId, pick.ownerVersion));
      }).pipe(Effect.ensuring(Effect.sync(() => {
        setCreatingReplacement(false);
      })));
    }));
  }

  function commitTavernImport(input: TavernJsonImportCommitInput): Promise<readonly TavernImportFailure[]> {
    return runPromise(Effect.gen(function* () {
      if (importing) return [];
      setMessage(null);
      setNotice(null);
      setImporting(true);
      return yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        const failures = yield* awaitPort(importTavernEntries({
          draftId: initialList.draftId,
          mode: input.mode,
          entries: input.entries,
          structural: (operation, mutate) => listController.structural(operation, mutate),
          onProgress: input.onProgress,
        }));
        const reloadFailed = listController.readSnapshot().state === 'conflict';
        setEntryListStale(reloadFailed);
        if (input.mode === 'replace') {
          entryRequestSequence.current += 1;
          pendingListFocusRef.current = '';
          setSelected(null);
          replaceEntryUrlParam(null);
        }
        // The dialog stays open to list and retry the entries it could not create.
        if (failures.length === 0) setImportOpen(false);
        setNotice({
          kind: 'import',
          messageKey: reloadFailed
            ? "entryworkspace.theImportWasSubmittedButTheEntryListCould"
            : input.mode === 'replace'
              ? "entryworkspace.replacedAndImportedEntries"
              : "entryworkspace.appendedImportedEntries",
          parameters: { value1: input.entries.length - failures.length },
        });
        return failures;
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          setImporting(false);
        })),
      );
    }));
  }

  // Reordering scripts is script editing; it follows the Editor availability.
  function orderingLockedFor(type: EntryType): boolean {
    return editorEntryKind(type).requiresScriptEditing && !scriptEditingEnabled;
  }

  function orderingLocked(type: EntryType): boolean {
    return orderingDisabled || orderingLockedFor(type);
  }

  function updateOrder(key: WorkshopEntryOrderingKey, next: readonly string[]) {
    listController.update({
      ...listValue,
      ...byOrdering((orderingKey) => (
        orderingKey === key ? next : entriesByOrder[orderingKey].map((entry) => entry.entryId)
      )),
    });
  }

  function moveEntry(entryId: string, direction: -1 | 1) {
    const item = entries.find((entry) => entry.entryId === entryId);
    if (!item || item.operation !== 'add') return;
    const key = workshopEntryOrderingKey(item.type);
    if (orderingLocked(item.type)) return;
    const next = moveByOffset(entriesByOrder[key].map((entry) => entry.entryId), entryId, direction);
    if (next) updateOrder(key, next);
  }

  function moveEntryTo(activeId: string, overId: string) {
    // A drag may have started just before a structural mutation disabled its
    // handle. Guard the callback as well as the control so a late drop cannot
    // dirty the pre-mutation collection while its authoritative reload lands.
    const activeEntry = entries.find((entry) => entry.entryId === activeId);
    const overEntry = entries.find((entry) => entry.entryId === overId);
    if (!activeEntry || !overEntry || activeEntry.operation !== 'add' || overEntry.operation !== 'add') return;
    const key = workshopEntryOrderingKey(activeEntry.type);
    if (key !== workshopEntryOrderingKey(overEntry.type) || orderingLocked(activeEntry.type)) return;
    const next = reorderByIdentity(entriesByOrder[key].map((entry) => entry.entryId), activeId, overId);
    if (next) updateOrder(key, next);
  }

  function closeSelected() {
    return runPromise(Effect.gen(function* () {
      setMessage(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        entryRequestSequence.current += 1;
        if (selected) {
          pendingListFocusRef.current = entrySelectionControlId(selected.entryId);
        }
        setSelected(null);
        replaceEntryUrlParam(null);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "assetstylesworkspace.returnToTheListAfterSavingCompletes", operation: 'draft_save' });
        })),
      );
    }));
  }

  function startBatchSelection() {
    return runPromise(Effect.gen(function* () {
      if (orderingDisabled || batchDisabled || loading) return;
      setBatchPending('select');
      setMessage(null);
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushSelected());
        entryRequestSequence.current += 1;
        setSelected(null);
        replaceEntryUrlParam(null);
        setBatchSelection(new Set());
        window.requestAnimationFrame(() => {
          document.getElementById('entry-select-all')?.focus({ preventScroll: true });
        });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "entryworkspace.waitForSavingToCompleteBeforeSelectingMultipleEntries", operation: 'draft_save' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setBatchPending(null);
        })),
      );
    }));
  }

  function exitBatchSelection() {
    setBatchSelection(null);
    window.requestAnimationFrame(() => {
      batchButtonRef.current?.focus({ preventScroll: true });
    });
  }

  function toggleBatchEntry(entryId: string) {
    if (batchDisabled || batchDeleteOpen) return;
    setBatchSelection((current) => {
      if (current === null) return null;
      const next = new Set(current);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  }

  function removeBatchEntries() {
    return runPromise(Effect.gen(function* () {
      if (batchDisabled || selectedBatchIds.length === 0) return;
      const entryIds = selectedBatchIds;
      setBatchPending('delete');
      setMessage(null);
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(listController.structural('delete_draft_entries', (expectedRevision) => deleteEntries({
          draftId: initialList.draftId,
          expectedRevision,
          entryIds,
        })));
        const reloadFailed = coordinator.getSnapshot().blocked;
        setEntryListStale(reloadFailed);
        setBatchSelection(null);
        setNotice({
          kind: 'delete',
          messageKey: reloadFailed
            ? "entryworkspace.deletionCompletedButTheEntryListCouldNotBe"
            : "entryworkspace.deletedEntries",
          parameters: { value1: entryIds.length },
        });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "entryworkspace.theSelectedEntriesCouldNotBeDeleted", operation: 'delete_draft_entries' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setBatchDeleteOpen(false);
          setBatchPending(null);
        })),
      );
    }));
  }

  const closeRecursionForAllEntries = useCallback(() => runPromise(Effect.gen(function* () {
    if (closingRecursion) return;
    setClosingRecursion(true);
    setMessage(null);
    setNotice(null);
    yield* Effect.gen(function* () {
      yield* awaitPort(flushSelected());
      yield* awaitPort(listController.structural(
        'disable_draft_entry_recursion',
        (expectedRevision) => disableEntryRecursion({
          draftId: initialList.draftId,
          expectedRevision,
        }),
        selected ? [`entry:${selected.entryId}`] : [],
      ));
      setNotice({ kind: 'recursion', messageKey: "entryworkspace.recursiveActivationHasBeenDisabledForAllEntries" });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => Effect.sync(() => {
        setMessage({ error, fallbackKey: "entryworkspace.entryRecursionCouldNotBeDisabled", operation: 'disable_draft_entry_recursion' });
      })),
      Effect.ensuring(Effect.sync(() => {
        setClosingRecursion(false);
      })),
    );
  })), [closingRecursion, flushSelected, initialList.draftId, listController, selected]);

  const handleDeleted = useCallback((deletedEntryId: string) => {
    const visible = mutationEntriesRef.current ?? visibleEntriesRef.current;
    const deletedIndex = visible.findIndex(({ entryId }) => entryId === deletedEntryId);
    const fallback = visible[deletedIndex + 1]
      ?? visible[deletedIndex - 1]
      ?? null;
    pendingListFocusRef.current = fallback
      ? entrySelectionControlId(fallback.entryId)
      : '';
    entryRequestSequence.current += 1;
    setSelected(null);
    replaceEntryUrlParam(null);
  }, []);

  const saveMessage = presentDraftSaveMessage(listController.snapshot.message, locale);
  const operationError = renderedMessage ?? (entryListStale ? null : saveMessage);
  const describesScripts = scriptEditingEnabled || entriesByOrder.scriptOrder.length > 0;
  // New entries by name: the field-edited kinds. Regex and script entries come from a file.
  const newEntryTypes = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .filter((type) => !isWorkshopEntryResourceKind(type));
  const typeOptions = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .filter((type) => describesScripts || !editorEntryKind(type).requiresScriptEditing);
  const newLabelMax = editorEntryKind(newType).labelMaxLength;
  const replacements = entriesByOrder.replacements.length;
  const entriesWithIssues = entries.filter((entry) => authoritativeIssueCounts.has(entry.entryId)).length;
  // Long lists number their rows and get the overview rail in place of a scrollbar.
  const large = entries.length > LARGE_ENTRY_LIST;
  const selectedIndex = selected ? visibleEntries.findIndex((entry) => entry.entryId === selected.entryId) : -1;
  const previousEntry = selectedIndex > 0 ? visibleEntries[selectedIndex - 1] : undefined;
  const nextEntry = selectedIndex >= 0 ? visibleEntries[selectedIndex + 1] : undefined;
  const selectedNumber = (() => {
    if (!large || !selected) return undefined;
    const item = entries.find((entry) => entry.entryId === selected.entryId);
    if (!item) return undefined;
    const list = item.operation === 'replace' ? entriesByOrder.replacements : entriesByOrder[workshopEntryOrderingKey(item.type)];
    return list.findIndex((entry) => entry.entryId === item.entryId) + 1;
  })();
  const phoneView = selected || loading ? 'detail' : 'list';
  const orderingHint = view === 'grouped'
    ? translateCopy('browser.reorderInOrderView')
    : batchMode ? translateCopy('browser.reorderAfterSelecting') : translateCopy('browser.reorderHint');

  function openEntry(entry: EntryListItem | undefined) {
    if (!entry) return;
    void selectEntry(entry.entryId);
    window.requestAnimationFrame(() => {
      document.getElementById(entrySelectionControlId(entry.entryId))?.scrollIntoView({ block: 'nearest' });
    });
  }

  function clearFilters() {
    setBrowserFilters({ type: 'all', query: '' });
    setOnlyIssues(false);
    setOnlyChanges(false);
    if (batchMode) setBatchSelection(new Set());
  }

  function openFromComposer(open: (value: boolean) => void) {
    setComposerOpen(false);
    setMessage(null);
    setNotice(null);
    open(true);
  }

  const rowProps = {
    disabled: batchMode ? batchDisabled : collectionDisabled,
    numbered: large,
    orderingHint,
    selectedEntryId: selected?.entryId ?? null,
    selection: batchSelection,
    issueCountFor,
    issueSummaryFor,
    onMove: moveEntry,
    onReorder: moveEntryTo,
    onSelect: selectEntry,
    onToggle: toggleBatchEntry,
  };
  const orderLists = [
    ...WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => {
      const groupType = visibleByOrder[key][0]?.type;
      return groupType === undefined ? null : {
        key,
        title: translateCopy(entryOrderGroupTitle(groupType)),
        all: entriesByOrder[key],
        shown: visibleByOrder[key],
        contextId: `${workshopEntryOrderGroup(groupType)}-entry-order-sortable`,
        orderingDisabled: view === 'grouped' || orderingLockedFor(groupType),
      };
    }),
    visibleByOrder.replacements.length === 0 ? null : {
      key: 'replacements',
      title: translateCopy('entryworkspace.replacements'),
      all: entriesByOrder.replacements,
      shown: visibleByOrder.replacements,
      contextId: 'replacement-entry-list',
      orderingDisabled: true,
    },
  ].filter((list) => list !== null);
  // Grouped view: one fold per type, and one for the changes to existing entries.
  const folds = (() => {
    const byKey = new Map<string, EntryListItem[]>();
    for (const entry of visibleEntries) {
      const key = entry.operation === 'replace' ? 'replacements' : entry.type;
      byKey.set(key, [...byKey.get(key) ?? [], entry]);
    }
    return [...byKey.entries()]
      .sort((left, right) => right[1].length - left[1].length)
      .map(([key, list]) => ({
        key,
        label: key === 'replacements' ? translateCopy('entryworkspace.replacements') : entryTypeLabel(list[0]!.type, locale),
        list,
        hasIssues: list.some((entry) => authoritativeIssueCounts.has(entry.entryId)),
        all: key === 'replacements' ? entriesByOrder.replacements : entriesByOrder[workshopEntryOrderingKey(list[0]!.type)],
      }));
  })();
  const countLabel = (shown: number, total: number) => (filterActive
    ? translateCopy('browser.countOf', { value1: String(shown), value2: String(total) })
    : String(total));
  const footLeft = translateCopy(entriesWithIssues === 1 ? 'browser.footOne' : 'browser.footOther', {
    value1: String(entries.length),
    value2: String(entriesWithIssues),
  });
  const footRight = view === 'order' ? translateCopy('browser.reorderHint') : translateCopy('browser.reorderInOrderView');

  return (
    <section
      className="c-ed-section c-entries"
      data-view={phoneView}
      aria-labelledby="entries-title"
      onKeyDown={(event) => {
        // Alt+Up / Alt+Down steps through the list from anywhere outside a text field or a grip.
        const target = event.target as HTMLElement;
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        if (target.closest('input, textarea, select, [contenteditable="true"], .v2-row__grip')) return;
        event.preventDefault();
        openEntry(event.key === 'ArrowUp' ? previousEntry : nextEntry);
      }}
    >
      <SectionHead
        className="c-entries-head"
        headingId="entries-title"
        title={translateCopy("entryworkspace.contentEntries")}
        titleExtras={(
          <>
            <Badge variant="outline">{entries.length}</Badge>
            <HelpHint label={translateCopy("entryworkspace.contentEntries")}>
              {describesScripts
                ? translateCopy("entryworkspace.manageEntriesIncludingScripts")
                : translateCopy("browser.entriesHelp")}</HelpHint>
          </>
        )}
        actions={(
          <FeedbackStatus
            className="c-entries-head__feedback v2-feedback"
            label={operationError ? translateCopy("entryworkspace.entryActions") : notice?.kind === 'import' ? translateCopy("entryworkspace.importResults") : translateCopy("entryworkspace.entryActionResults")}
            message={operationError ?? renderedNotice ?? saveMessage}
            tone={operationError ? 'error' : entryListStale ? 'warning' : 'success'}
          >
            {renderedMessage && messageDetails ? <FailureDetails {...messageDetails} /> : null}
          </FeedbackStatus>
        )}
      />
      <div className="v2-entries" data-view={phoneView}>
        <aside id="entry-browser" className="v2-browser c-panel" tabIndex={-1} aria-label={translateCopy('browser.label')}>
          {batchMode ? (
            <div className="v2-toolbar v2-toolbar--select" aria-label={translateCopy("entryworkspace.bulkEntryActions")}>
              <Checkbox
                id="entry-select-all"
                aria-label={translateCopy("entryworkspace.selectAllCurrentResults")}
                checked={selectedBatchIds.length === 0 ? false : selectedBatchIds.length === visibleEntries.length ? true : 'indeterminate'}
                disabled={batchDisabled || visibleEntries.length === 0}
                onCheckedChange={(checked) => setBatchSelection(new Set(checked === true ? visibleEntries.map((entry) => entry.entryId) : []))}
              />
              <span className="v2-sel-count" role="status">
                {translateCopy('browser.selectedOf', { value1: String(selectedBatchIds.length), value2: String(visibleEntries.length) })}
              </span>
              <span className="v2-toolbar__end">
                <Tip content={translateCopy('browser.deleteSelected')}>
                  <Button
                    ref={batchDeleteButtonRef}
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="v2-danger"
                    aria-label={translateCopy('browser.deleteSelected')}
                    disabled={batchDisabled || selectedBatchIds.length === 0}
                    onClick={() => setBatchDeleteOpen(true)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </Tip>
                <Button size="sm" type="button" variant="outline" disabled={batchPending !== null} onClick={exitBatchSelection}>
                  {translateCopy('browser.done')}
                </Button>
              </span>
            </div>
          ) : (
            <div className="v2-toolbar">
              <label className="v2-search">
                <Search aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={translateCopy("entryworkspace.searchEntries")}
                  aria-label={translateCopy('browser.searchLabel')}
                  disabled={batchPending !== null || batchDeleteOpen}
                  onChange={(event) => setBrowserFilters({ type: filter, query: event.currentTarget.value })}
                />
                <kbd className="v2-kbd">/</kbd>
              </label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="v2-filter-btn"
                    aria-label={filter === 'all' ? translateCopy('browser.typeAll') : translateCopy('browser.typeIs', { value1: entryTypeLabel(filter, locale) })}
                    title={filter === 'all' ? translateCopy('browser.typeAll') : translateCopy('browser.typeIs', { value1: entryTypeLabel(filter, locale) })}
                  >
                    <ListFilter aria-hidden="true" />
                    {filter === 'all' ? null : <span className="v2-icon-btn__badge">1</span>}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="v2-menu">
                  <p className="v2-menu__label">{translateCopy('entryworkspace.newEntryType')}</p>
                  <DropdownMenuRadioGroup value={filter} onValueChange={(value) => setBrowserFilters({ type: value as typeof filter, query })}>
                    <DropdownMenuRadioItem value="all">{translateCopy("entryworkspace.allTypes")}</DropdownMenuRadioItem>
                    {typeOptions.map((type) => (
                      <DropdownMenuRadioItem key={type} value={type}>{entryTypeLabel(type, locale)}</DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Tip content={translateCopy('browser.selectEntries')}>
                <Button
                  ref={batchButtonRef}
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={batchPending === 'select' ? translateCopy("entryworkspace.saving") : translateCopy('browser.selectEntries')}
                  disabled={orderingDisabled || batchDisabled || loading || visibleEntries.length === 0}
                  onClick={() => void startBatchSelection()}
                >
                  <ListChecks aria-hidden="true" />
                </Button>
              </Tip>
              <Popover open={composerOpen} onOpenChange={setComposerOpen}>
                <PopoverTrigger asChild>
                  <Button type="button" className="v2-new" disabled={orderingDisabled}>
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    {translateCopy('browser.new')}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" side="bottom" className="v2-composer" aria-label={translateCopy('browser.newEntry')}>
                  <div className="v2-composer__head">
                    <h3>{translateCopy('browser.newEntry')}</h3>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('browser.close')} onClick={() => setComposerOpen(false)}>
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="v2-field">
                    <span className="v2-label">{translateCopy('entryworkspace.newEntryType')}</span>
                    <div className="c-segmented v2-seg-fill" role="group" aria-label={translateCopy('entryworkspace.newEntryType')}>
                      {newEntryTypes.map((type) => (
                        <button
                          key={type}
                          type="button"
                          className="c-segmented__item"
                          aria-pressed={newType === type}
                          onClick={() => setNewType(type)}
                        >
                          <EntryTypeIcon type={type} />
                          {entryTypeLabel(type, locale)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="v2-field">
                    <label className="v2-label" htmlFor="entry-new-name">
                      {translateCopy('browser.name')}
                      <span className="v2-label__aside">{`${codePointLength(newLabel)} / ${newLabelMax}`}</span>
                    </label>
                    <Textarea
                      id="entry-new-name"
                      rows={2}
                      className="v2-composer__name"
                      value={newLabel}
                      {...codePointLimit(newLabelMax)}
                      placeholder={isWorkshopEntryResourceKind(newType) ? '' : translateCopy(editorEntryForm(newType).namePlaceholder)}
                      onChange={(event) => setNewLabel(event.currentTarget.value.replace(/\n/gu, ''))}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        if (newLabel.trim()) void addEntry();
                      }}
                    />
                    <p className="v2-hint">{translateCopy('browser.nameHint')}</p>
                  </div>
                  <div className="v2-composer__foot">
                    <Button type="button" variant="ghost" onClick={() => setComposerOpen(false)}>{translateCopy('browser.cancel')}</Button>
                    <Button type="button" disabled={!newLabel.trim() || orderingDisabled} onClick={() => void addEntry()}>
                      {creating ? translateCopy("entryworkspace.creating") : translateCopy('browser.createType', { value1: entryTypeLabel(newType, locale).toLocaleLowerCase(locale) })}
                    </Button>
                  </div>
                  <div className="v2-composer__or">
                    <p>{translateCopy('browser.orStartFrom')}</p>
                    <ComposerOption icon={<PenSquare aria-hidden="true" />} title={translateCopy('entryworkspace.replaceExisting')} detail={translateCopy('browser.replaceExistingDetail')} onSelect={() => openFromComposer(setReplaceOpen)} />
                    <ComposerOption icon={<Import aria-hidden="true" />} title={translateCopy('entryworkspace.importTavernJson')} detail={translateCopy('browser.importTavernDetail')} onSelect={() => openFromComposer(setImportOpen)} />
                    <ComposerOption icon={<FileText aria-hidden="true" />} title={translateCopy('browser.importResource')} detail={translateCopy('browser.importResourceDetail')} onSelect={() => openFromComposer(setImportOpen)} />
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          )}
          <div className="v2-scope">
            <Segmented
              label={translateCopy('browser.view')}
              value={view}
              options={[['order', translateCopy('browser.order')], ['grouped', translateCopy('browser.grouped')]]}
              onChange={setView}
            />
            <Tip content={onlyIssues ? translateCopy('browser.onlyIssuesOn') : translateCopy('browser.onlyIssuesOff', { value1: String(entriesWithIssues) })}>
              <button
                type="button"
                className="v2-filter-chip v2-filter-chip--error"
                aria-pressed={onlyIssues}
                aria-label={translateCopy('browser.issues')}
                onClick={() => {
                  setOnlyIssues(!onlyIssues);
                  // A filter change clears the selection, so no hidden entry stays selected.
                  if (batchMode) setBatchSelection(new Set());
                }}
              >
                <i />{entriesWithIssues}
              </button>
            </Tip>
            <Tip content={onlyChanges ? translateCopy('browser.onlyChangesOn') : translateCopy('browser.onlyChangesOff', { value1: String(replacements) })}>
              <button
                type="button"
                className="v2-filter-chip v2-filter-chip--gold"
                aria-pressed={onlyChanges}
                aria-label={translateCopy('browser.changes')}
                onClick={() => {
                  setOnlyChanges(!onlyChanges);
                  // A filter change clears the selection, so no hidden entry stays selected.
                  if (batchMode) setBatchSelection(new Set());
                }}
              >
                <i />{replacements}
              </button>
            </Tip>
            {view === 'grouped' ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="v2-groupby" title={translateCopy('browser.groupByIs', { value1: translateCopy('browser.groupByType') })}>
                    <span className="v2-btn-text">{translateCopy('browser.groupByType')}</span>
                    <ChevronDown aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="v2-menu">
                  <p className="v2-menu__label">{translateCopy('browser.groupBy')}</p>
                  <DropdownMenuRadioGroup value="type">
                    <DropdownMenuRadioItem value="type">{translateCopy('browser.groupByType')}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setOpenFolds(new Set())}>{translateCopy('browser.collapseAll')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <span className="v2-range" role="status">
              {filterActive
                ? translateCopy('browser.countOf', { value1: String(visibleEntries.length), value2: String(entries.length) })
                : translateCopy('browser.entriesCount', { value1: String(entries.length) })}
            </span>
          </div>
          <div className="v2-list-wrap">
            <div
              ref={listRef}
              id="entry-order-list"
              tabIndex={-1}
              className={large ? 'v2-vlist is-large' : 'v2-vlist'}
            >
              {visibleEntries.length === 0 ? (
                <div className="v2-list-empty">
                  <p>{translateCopy("entryworkspace.noMatchingEntries")}</p>
                  {filterActive ? (
                    <Button type="button" variant="outline" size="sm" onClick={clearFilters}>{translateCopy('browser.clearFilters')}</Button>
                  ) : null}
                </div>
              ) : view === 'order' ? orderLists.map((list) => (
                <section key={list.key} aria-label={list.title}>
                  <h3 id={`${list.contextId}-title`} className="v2-group-head">
                    {list.title}<span>{countLabel(list.shown.length, list.all.length)}</span>
                  </h3>
                  <EntryRows
                    {...rowProps}
                    allEntries={list.all}
                    contextId={list.contextId}
                    orderingDisabled={list.orderingDisabled}
                    entries={list.shown}
                  />
                </section>
              )) : folds.map((fold) => (
                <Collapsible
                  key={fold.key}
                  open={openFolds.has(fold.key)}
                  onOpenChange={(open) => setOpenFolds((current) => {
                    const next = new Set(current);
                    if (open) next.add(fold.key);
                    else next.delete(fold.key);
                    return next;
                  })}
                >
                  <CollapsibleTrigger className="v2-fold">
                    <ChevronRight aria-hidden="true" />
                    <span className="v2-fold__label">{fold.label}</span>
                    <small>{fold.list.length}</small>
                    <span className={fold.hasIssues ? 'v2-dot' : 'v2-dot is-hidden'} title={translateCopy('browser.foldHasIssues')} />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <EntryRows
                      {...rowProps}
                      allEntries={fold.all}
                      contextId={`entry-fold-${fold.key}`}
                      orderingDisabled
                      entries={fold.list}
                    />
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </div>
            {large ? (
              <OverviewRail
                listRef={listRef}
                marks={visibleEntries.flatMap((entry, index) => {
                  const top = ((index + 0.5) / visibleEntries.length) * 100;
                  const label = entryListLabel(entry);
                  const marks: OverviewMark[] = [];
                  if (authoritativeIssueCounts.has(entry.entryId)) {
                    marks.push({ key: `${entry.entryId}:issue`, top, tone: 'error', title: `${label}: ${issueSummaryFor(entry.entryId) ?? ''}`, entry });
                  } else if (entry.operation === 'replace') {
                    marks.push({ key: `${entry.entryId}:change`, top, tone: 'gold', title: translateCopy('browser.railChanged', { value1: label }), entry });
                  }
                  if (entry.entryId === selected?.entryId) {
                    marks.push({ key: `${entry.entryId}:current`, top, tone: 'current', title: translateCopy('browser.railOpen', { value1: label }), entry });
                  }
                  return marks;
                })}
                label={translateCopy('browser.overview')}
                onOpen={openEntry}
              />
            ) : null}
          </div>
          <div className="v2-browser__foot">
            <Tip content={footLeft}><span className="v2-foot__left" tabIndex={0}>{footLeft}</span></Tip>
            <Tip content={footRight} align="end"><span className="v2-foot__right" tabIndex={0}>{footRight}</span></Tip>
          </div>
        </aside>
        <div className="c-entries-detail">
          {selected ? (
            <>
              <div className="v2-phone-back">
                <Button type="button" variant="ghost" size="sm" onClick={() => void closeSelected()}>
                  <ChevronLeft aria-hidden="true" data-icon="inline-start" />
                  {translateCopy("entryworkspace.contentEntries")}
                </Button>
                <span>
                  {selectedIndex >= 0
                    ? translateCopy('browser.countOf', { value1: String(selectedIndex + 1), value2: String(visibleEntries.length) })
                    : null}
                </span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('browser.previousEntry')} disabled={!previousEntry} onClick={() => openEntry(previousEntry)}>
                  <ChevronUp aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('browser.nextEntry')} disabled={!nextEntry} onClick={() => openEntry(nextEntry)}>
                  <ChevronDown aria-hidden="true" />
                </Button>
              </div>
              <EntryEditor
                key={selected.entryId}
                initialOwnerVersion={initialOwnerVersion}
                assets={assetItems}
                closeAllRecursionPending={closingRecursion}
                editable={editable && !entryListStale && !importing && batchPending === null}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                listNumber={selectedNumber}
                onCloseAllRecursion={closeRecursionForAllEntries}
                onDeleted={handleDeleted}
                onEntryCollectionMutationPendingChange={handleCollectionMutationPending}
                onNext={nextEntry ? () => openEntry(nextEntry) : undefined}
                onPrevious={previousEntry ? () => openEntry(previousEntry) : undefined}
                onUploadImage={uploadEntryImage}
                textPosition={navigation?.textPosition ?? null}
              />
            </>
          ) : loading ? (
            <div className="c-entries-skeleton v2-editor c-panel" role="status">
              <span className="c-skeleton c-entries-skeleton__title" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__block" />
              <span className="c-entries-sr">{translateCopy("entryworkspace.loadingEntry")}</span>
            </div>
          ) : (
            <div className="v2-editor c-panel v2-nothing">
              <p>{translateCopy('browser.nothingOpen')}</p>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (batchPending !== 'delete') setBatchDeleteOpen(open);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = batchDeleteButtonRef.current ?? batchButtonRef.current;
          if (target && !target.disabled) target.focus({ preventScroll: true });
          else document.getElementById('entry-browser')?.focus({ preventScroll: true });
        }}
        title={translateCopy("entryworkspace.deleteTheSelectedEntries", { value1: String(selectedBatchIds.length) })}
        description={translateCopy("entryworkspace.deletionCannotBeUndoneAndOnlyAffectsTheCurrent")}
        confirmLabel={translateCopy("entryworkspace.deleteEntries", { value1: String(selectedBatchIds.length) })}
        destructive
        busy={batchDisabled || selectedBatchIds.length === 0}
        onConfirm={() => void removeBatchEntries()}
      />
      <TavernJsonImportDialog
        existingEntries={entries.flatMap((entry) => (entry.operation === 'add'
          ? [{ type: entry.type, localId: entry.localId }]
          : []))}
        scriptEditingEnabled={scriptEditingEnabled}
        importing={importing}
        open={importOpen}
        onImport={commitTavernImport}
        onOpenChange={setImportOpen}
      />
      <ReplacementPickerDialog
        open={replaceOpen}
        scriptEditingEnabled={scriptEditingEnabled}
        creating={creatingReplacement}
        onOpenChange={setReplaceOpen}
        onPick={createReplacementEntry}
      />
    </section>
  );
}

/** Entry lists longer than this number their rows and show the overview rail. */
const LARGE_ENTRY_LIST = 40;

/** A text or control with its explanation in a tooltip. */
function Tip({ children, content, align = 'center' }: Readonly<{ children: ReactNode; content: ReactNode; align?: 'start' | 'center' | 'end' }>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" align={align}>{content}</TooltipContent>
    </Tooltip>
  );
}

/** One way to start an entry other than by name, in the New entry popover. */
function ComposerOption({ icon, title, detail, onSelect }: Readonly<{ icon: ReactNode; title: string; detail: string; onSelect: () => void }>) {
  return (
    <button type="button" className="v2-option" onClick={onSelect}>
      <span className="v2-option__icon">{icon}</span>
      <span><b>{title}</b><small>{detail}</small></span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}

type OverviewMark = Readonly<{
  key: string;
  top: number;
  tone: 'error' | 'gold' | 'current';
  title: string;
  entry: EntryListItem;
}>;

/**
 * The overview rail of a long list, in place of its scrollbar: issue (red), change (gold) and open-entry marks
 * along the whole list over a draggable thumb; a click on the track scrolls there, a mark opens its entry.
 */
function OverviewRail({ listRef, marks, label, onOpen }: Readonly<{
  listRef: RefObject<HTMLDivElement | null>;
  marks: readonly OverviewMark[];
  label: string;
  onOpen: (entry: EntryListItem) => void;
}>) {
  const thumbRef = useRef<HTMLSpanElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const thumb = thumbRef.current;
    if (!list || !thumb) return undefined;
    const update = () => {
      if (!list.scrollHeight) return;
      thumb.style.top = `${(list.scrollTop / list.scrollHeight) * 100}%`;
      thumb.style.height = `${Math.max(4, (list.clientHeight / list.scrollHeight) * 100)}%`;
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(list);
    list.addEventListener('scroll', update, { passive: true });
    return () => {
      observer?.disconnect();
      list.removeEventListener('scroll', update);
    };
  }, [listRef, marks.length]);
  return (
    <div
      ref={railRef}
      className="v2-rail"
      role="group"
      aria-label={label}
      onPointerDown={(event) => {
        const list = listRef.current;
        if (event.target !== event.currentTarget || !list) return;
        const rect = event.currentTarget.getBoundingClientRect();
        list.scrollTo({ top: ((event.clientY - rect.top) / rect.height) * list.scrollHeight - list.clientHeight / 2, behavior: 'smooth' });
      }}
    >
      <span
        ref={thumbRef}
        className="v2-rail__thumb"
        onPointerDown={(event) => {
          const list = listRef.current;
          const rail = railRef.current;
          if (!list || !rail) return;
          event.preventDefault();
          event.stopPropagation();
          const startY = event.clientY;
          const start = list.scrollTop;
          const ratio = list.scrollHeight / rail.getBoundingClientRect().height;
          rail.classList.add('is-dragging');
          const move = (moved: PointerEvent) => { list.scrollTop = start + (moved.clientY - startY) * ratio; };
          const up = () => {
            rail.classList.remove('is-dragging');
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
      />
      {marks.map((mark) => (
        <button
          key={mark.key}
          type="button"
          tabIndex={-1}
          className={`v2-rail__mark v2-rail__mark--${mark.tone}`}
          style={{ top: `${mark.top}%` }}
          title={mark.title}
          aria-label={mark.title}
          onClick={() => onOpen(mark.entry)}
        />
      ))}
    </div>
  );
}
