'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import type { MessageParameters } from '@daoyuan/i18n/core';
import { messages } from './messages';
import { useRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';


import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { cn } from '@daoyuan/ui/cn';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { FilePenLine, Import, ListChecks, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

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
  workshopReleaseInventoryEntryIds,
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
import { EditorBackButton } from '../EditorBackButton';
import {
  entryRegionIdForPointer,
  focusEditorElement,
} from '../navigation';
import { useEntryImageUpload } from './use-entry-image-upload';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { EntryEditor } from './EntryEditor';
import { ReplacementPickerDialog, type ReplacementPick } from './ReplacementPickerDialog';
import { createReplacement } from '../../api/replacements';
import { editorEntryForm, entryOrderGroupTitle, entryTypeLabel } from './kinds';
import { importTavernEntries, type TavernImportFailure } from './entry-import';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { EntryOrderGroup, entryListLabel, entrySelectionControlId, type EntryListItem } from './EntryOrderGroup';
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

type EntryOrderings<Value> = Readonly<Record<WorkshopEntryOrderingKey, Value>>;

type EntryCollectionValue = EntryOrderings<readonly string[]> & Readonly<{
  entries: readonly EntryListItem[];
}>;

/** One value per entry ordering, in signed inventory order. */
function byOrdering<Value>(value: (key: WorkshopEntryOrderingKey) => Value): EntryOrderings<Value> {
  return Object.fromEntries(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [key, value(key)])) as EntryOrderings<Value>;
}

/** The additions of one ordering; a replacement has no ordering slot. */
function entriesOf(entries: readonly EntryListItem[], key: WorkshopEntryOrderingKey): EntryListItem[] {
  return entries.filter((entry) => entry.operation === 'add' && workshopEntryOrderingKey(entry.type) === key);
}

/** Replacements, after the ordered entries by entry ID as the server lists them. */
function replacementsOf(entries: readonly EntryListItem[]): EntryListItem[] {
  return entries.filter((entry) => entry.operation === 'replace');
}

function entryCollectionValue(entries: readonly EntryListItem[]): EntryCollectionValue {
  return {
    entries,
    ...byOrdering((key) => entriesOf(entries, key).map((entry) => entry.entryId)),
  };
}

function orderedEntryItems(value: EntryCollectionValue): readonly EntryListItem[] {
  const byId = new Map(value.entries.map((entry) => [entry.entryId, entry]));
  const orderedIds = workshopReleaseInventoryEntryIds(value);
  const ordered = orderedIds.flatMap((entryId) => {
    const entry = byId.get(entryId);
    return entry ? [entry] : [];
  });
  const orderedSet = new Set(orderedIds);
  return [
    ...ordered,
    ...value.entries.filter((entry) => !orderedSet.has(entry.entryId)),
  ];
}

function entryOrdersEqual(left: EntryCollectionValue, right: EntryCollectionValue): boolean {
  return WORKSHOP_ENTRY_ORDERING_KEYS.every((key) => (
    left[key].length === right[key].length
    && left[key].every((entryId, index) => entryId === right[key][index])
  ));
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
    value: entryCollectionValue(initialList.entries),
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
  const workspaceRef = useRef<HTMLElement>(null);
  const browserRef = useRef<HTMLElement>(null);
  const entryRequestSequence = useRef(0);
  const pendingListFocusRef = useRef<string | null>(null);
  const listValue = listController.snapshot.value;
  const assetItems = assetController.snapshot.value;
  const entries = useMemo(() => orderedEntryItems(listValue), [listValue]);
  const entriesByOrder = useMemo(() => byOrdering((key) => entriesOf(entries, key)), [entries]);
  const visibleEntries = useMemo(() => {
    const normalizedQuery = query.toLocaleLowerCase('zh-CN');
    return entries.filter((entry) => (
      (filter === 'all' || entry.type === filter)
      && entryListLabel(entry).toLocaleLowerCase('zh-CN').includes(normalizedQuery)
    ));
  }, [entries, filter, query]);
  const visibleByOrder = useMemo(() => byOrdering((key) => entriesOf(visibleEntries, key)), [visibleEntries]);
  const allReplacements = useMemo(() => replacementsOf(entries), [entries]);
  const visibleReplacements = useMemo(() => replacementsOf(visibleEntries), [visibleEntries]);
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
  const filterActive = filter !== 'all' || query !== '';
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

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    const browser = browserRef.current;
    if (!workspace || !browser) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      if (getComputedStyle(browser).position !== 'sticky' || browser.getClientRects().length === 0) {
        browser.style.removeProperty('--entry-browser-viewport-offset');
        return;
      }
      // The normal-flow top and the stuck top differ, especially while details load.
      const offset = `${Math.max(0, Math.ceil(browser.getBoundingClientRect().top))}px`;
      if (browser.style.getPropertyValue('--entry-browser-viewport-offset') !== offset) {
        browser.style.setProperty('--entry-browser-viewport-offset', offset);
      }
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };
    const onScroll = (event: Event) => {
      if (event.target === browser) return;
      if (event.target instanceof Element && !event.target.contains(browser)) return;
      schedule();
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    observer?.observe(workspace);
    observer?.observe(browser);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      browser.style.removeProperty('--entry-browser-viewport-offset');
    };
  }, []);

  useEffect(() => {
    const targetId = pendingListFocusRef.current;
    if (selected !== null || loading || targetId === null) return;
    pendingListFocusRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId)
        ?? document.querySelector<HTMLElement>('.c-entries-browser__create input');
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entries, loading, selected]);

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
  const issueCountFor = useCallback((entryId: string) => (
    authoritativeIssueCounts.get(entryId) ?? 0
  ), [authoritativeIssueCounts]);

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
          const created = yield* awaitPort(createReplacement({
            draftId: initialList.draftId,
            expectedRevision,
            type: pick.type,
            target: pick.target,
            ownerVersion: pick.ownerVersion,
            patch: [],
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
  const selectedLabel = selected
    ? (() => {
      const item = entries.find((entry) => entry.entryId === selected.entryId);
      return item ? entryListLabel(item) : null;
    })()
    : null;
  const newResourceEntry = isWorkshopEntryResourceKind(newType);
  const newEntryPlaceholder = newResourceEntry ? '' : translateCopy(editorEntryForm(newType).namePlaceholder);
  const describesScripts = scriptEditingEnabled || entriesByOrder.scriptOrder.length > 0;
  // Script types are offered only while scripts are editable or described.
  const entryTypeOptions = (scriptsShown: boolean) => workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .filter((type) => scriptsShown || !editorEntryKind(type).requiresScriptEditing)
    .map((type) => (
      <NativeSelectOption key={type} value={type}>{entryTypeLabel(type, locale)}</NativeSelectOption>
    ));

  return (
    <section ref={workspaceRef} className="c-ed-section c-entries" aria-labelledby="entries-title">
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
                : translateCopy("entryworkspace.manageWorldbookCharacterAndRegexEntriesDragToReorder")}</HelpHint>
          </>
        )}
        actions={(
          <>
            <FeedbackStatus
              className="c-entries-head__feedback"
              label={operationError ? translateCopy("entryworkspace.entryActions") : notice?.kind === 'import' ? translateCopy("entryworkspace.importResults") : translateCopy("entryworkspace.entryActionResults")}
              message={operationError ?? renderedNotice ?? saveMessage}
              tone={operationError ? 'error' : entryListStale ? 'warning' : 'success'}
            >
              {renderedMessage && messageDetails ? <FailureDetails {...messageDetails} /> : null}
            </FeedbackStatus>
            {!batchMode ? (
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={translateCopy("entryworkspace.replaceExisting")}
                title={translateCopy("entryworkspace.replaceExisting")}
                disabled={orderingDisabled}
                onClick={() => {
                  setMessage(null);
                  setNotice(null);
                  setReplaceOpen(true);
                }}
              >
                <FilePenLine aria-hidden="true" />
              </Button>
            ) : null}
            {!batchMode ? (
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={translateCopy("entryworkspace.importTavernJson")}
                title={translateCopy("entryworkspace.importTavernJson")}
                disabled={orderingDisabled}
                onClick={() => {
                  setMessage(null);
                  setNotice(null);
                  setImportOpen(true);
                }}
              >
                <Import aria-hidden="true" />
              </Button>
            ) : null}
          </>
        )}
      />
      <div className={cn('c-entries-layout', (selected || loading) && 'has-selection')}>
        <aside ref={browserRef} id="entry-browser" className="c-entries-browser c-panel" tabIndex={-1}>
          {!batchMode ? (
            <div className="c-entries-browser__create">
              <NativeSelect aria-label={translateCopy("entryworkspace.newEntryType")} value={newType} disabled={orderingDisabled} onChange={(event) => setNewType(event.currentTarget.value as EntryType)}>
                {entryTypeOptions(scriptEditingEnabled)}
              </NativeSelect>
              {newResourceEntry ? (
                <Button type="button" disabled={orderingDisabled} onClick={() => void addEntry()}>{translateCopy("entryworkspace.importEntryFile")}</Button>
              ) : (
                <div className="c-entries-browser__create-fields">
                  <Input aria-label={translateCopy("entryworkspace.newEntryName")} value={newLabel} {...codePointLimit(editorEntryKind(newType).labelMaxLength)} disabled={orderingDisabled} placeholder={newEntryPlaceholder} onChange={(event) => setNewLabel(event.currentTarget.value)} />
                  <Button type="button" disabled={!newLabel || orderingDisabled} onClick={() => void addEntry()}>{creating ? translateCopy("entryworkspace.creating") : translateCopy("entryworkspace.create")}</Button>
                </div>
              )}
            </div>
          ) : null}
          <div className="c-entries-browser__filters">
            <Input value={query} placeholder={translateCopy("entryworkspace.searchEntries")} aria-label={translateCopy("entryworkspace.searchEntries")} disabled={batchPending !== null || batchDeleteOpen} onChange={(event) => {
              setBrowserFilters({ type: filter, query: event.currentTarget.value });
              if (batchMode) setBatchSelection(new Set());
            }} />
            <NativeSelect value={filter} aria-label={translateCopy("entryworkspace.filterEntryTypes")} disabled={batchPending !== null || batchDeleteOpen} onChange={(event) => {
              setBrowserFilters({ type: event.currentTarget.value as typeof filter, query });
              if (batchMode) setBatchSelection(new Set());
            }}>
              <NativeSelectOption value="all">{translateCopy("entryworkspace.allTypes")}</NativeSelectOption>
              {entryTypeOptions(describesScripts)}
            </NativeSelect>
          </div>
          <div className="c-entries-batch" aria-label={translateCopy("entryworkspace.bulkEntryActions")}>
            {batchMode ? (
              <>
                <Field orientation="horizontal" className="c-entries-batch__select-all">
                  <Checkbox
                    id="entry-select-all"
                    aria-label={translateCopy("entryworkspace.selectAllCurrentResults")}
                    checked={selectedBatchIds.length === 0 ? false : selectedBatchIds.length === visibleEntries.length ? true : 'indeterminate'}
                    disabled={batchDisabled || visibleEntries.length === 0}
                    onCheckedChange={(checked) => setBatchSelection(new Set(checked === true ? visibleEntries.map((entry) => entry.entryId) : []))}
                  />
                  <FieldLabel htmlFor="entry-select-all">
                    <span className="c-entries-batch__full-label">{translateCopy("entryworkspace.selectAllCurrentResults")}</span>
                    <span className="c-entries-batch__compact-label">{translateCopy("entryworkspace.selectAll")}</span>
                  </FieldLabel>
                </Field>
                <span className="c-entries-batch__count" role="status">{translateCopy("entryworkspace.selected", { value1: String(selectedBatchIds.length) })}</span>
                <div className="c-entries-batch__actions">
                  <Button
                    ref={batchDeleteButtonRef}
                    size="sm"
                    type="button"
                    variant="destructive"
                    disabled={batchDisabled || selectedBatchIds.length === 0}
                    onClick={() => setBatchDeleteOpen(true)}
                  >
                    <Trash2 aria-hidden="true" data-icon="inline-start" />
                    {translateCopy("entryworkspace.deleteSelected", { value1: String(selectedBatchIds.length) })}
                  </Button>
                  <Button size="sm" type="button" variant="ghost" aria-label={translateCopy("entryworkspace.exitBulkSelection")} disabled={batchPending !== null} onClick={exitBatchSelection}>
                    <span className="c-entries-batch__full-label">{translateCopy("entryworkspace.exitBulkSelection")}</span>
                    <span className="c-entries-batch__compact-label">{translateCopy("entryworkspace.exit")}</span>
                  </Button>
                </div>
              </>
            ) : (
              <Button
                ref={batchButtonRef}
                size="sm"
                type="button"
                variant="ghost"
                disabled={orderingDisabled || batchDisabled || loading || visibleEntries.length === 0}
                onClick={() => void startBatchSelection()}
              >
                <ListChecks aria-hidden="true" data-icon="inline-start" />
                {batchPending === 'select' ? translateCopy("entryworkspace.saving") : translateCopy("entryworkspace.bulkSelection")}
              </Button>
            )}
          </div>
          <div id="entry-order-list" tabIndex={-1}>
            {visibleEntries.length === 0 ? <p className="c-entries-browser__empty">{translateCopy("entryworkspace.noMatchingEntries")}</p> : (
              <>
                {batchMode ? (
                  <p className="c-entries-hint">{translateCopy("entryworkspace.changingSearchOrFiltersClearsTheSelection")}</p>
                ) : filterActive ? (
                  <p className="c-entries-hint">{translateCopy("entryworkspace.sortingWhileFilteredAppliesToTheCompleteList")}</p>
                ) : null}
                <div className="c-entries-order-groups">
                  {WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => {
                    const groupType = visibleByOrder[key][0]?.type;
                    return groupType === undefined ? null : (
                      <EntryOrderGroup
                        key={key}
                        allEntries={entriesByOrder[key]}
                        contextId={`${workshopEntryOrderGroup(groupType)}-entry-order-sortable`}
                        disabled={batchMode ? batchDisabled : collectionDisabled}
                        orderingDisabled={orderingLockedFor(groupType)}
                        entries={visibleByOrder[key]}
                        selectedEntryId={selected?.entryId ?? null}
                        selection={batchSelection}
                        title={translateCopy(entryOrderGroupTitle(groupType))}
                        issueCountFor={issueCountFor}
                        onMove={moveEntry}
                        onReorder={moveEntryTo}
                        onSelect={selectEntry}
                        onToggle={toggleBatchEntry}
                      />
                    );
                  })}
                  {visibleReplacements.length === 0 ? null : (
                    <EntryOrderGroup
                      allEntries={allReplacements}
                      contextId="replacement-entry-list"
                      disabled={batchMode ? batchDisabled : collectionDisabled}
                      orderingDisabled
                      entries={visibleReplacements}
                      selectedEntryId={selected?.entryId ?? null}
                      selection={batchSelection}
                      title={translateCopy("entryworkspace.replacements")}
                      issueCountFor={issueCountFor}
                      onMove={moveEntry}
                      onReorder={moveEntryTo}
                      onSelect={selectEntry}
                      onToggle={toggleBatchEntry}
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
        <div className="c-entries-detail">
          {selected ? (
            <>
              <div className="c-entries-detail__bar">
                <EditorBackButton
                  className="c-entries-detail__back"
                  onClick={() => void closeSelected()}
                />
                {selectedLabel ? <span className="c-entries-detail__name c-truncate">{selectedLabel}</span> : null}
              </div>
              <EntryEditor
                key={selected.entryId}
                assets={assetItems}
                closeAllRecursionPending={closingRecursion}
                editable={editable && !entryListStale && !importing && batchPending === null}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                initialOwnerVersion={initialOwnerVersion}
                onCloseAllRecursion={closeRecursionForAllEntries}
                onDeleted={handleDeleted}
                onEntryCollectionMutationPendingChange={handleCollectionMutationPending}
                onUploadImage={uploadEntryImage}
                textPosition={navigation?.textPosition ?? null}
              />
            </>
          ) : loading ? (
            <div className="c-entries-skeleton" role="status">
              <span className="c-skeleton c-entries-skeleton__title" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__block" />
              <span className="c-entries-sr">{translateCopy("entryworkspace.loadingEntry")}</span>
            </div>
          ) : (
            <div className="c-empty">
              <p className="c-empty__description">{translateCopy("entryworkspace.selectAnEntryToStartEditing")}</p>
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
        draftId={initialList.draftId}
        open={replaceOpen}
        scriptEditingEnabled={scriptEditingEnabled}
        creating={creatingReplacement}
        onOpenChange={setReplaceOpen}
        onPick={createReplacementEntry}
      />
    </section>
  );
}
