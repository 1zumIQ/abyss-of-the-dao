'use client';
import { DAOYUAN_CORE_ID, injectionId } from '@daoyuan/content/workshop-identity';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import { Button } from '@daoyuan/ui/button';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from '@daoyuan/ui/drawer';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@daoyuan/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import {
  ArchiveRestore, ArrowUpCircle, ChevronLeft, ChevronRight, ListChecks, ListX,
  MoreHorizontal, Pencil, Pin, PinOff, RotateCcw, Search, Trash2, Undo2, X, type LucideIcon,
} from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  configurationSearchKeys,
  matchConfigurationText,
  normalizeConfigurationSearchText,
  type ConfigurationEntryTitleV1,
  type LocalPreviewActionResult,
  type LocalPreviewBundle,
  type LocalPreviewGraphNodeViewModelV1,
  type PackageIntent,
  type LocalPreviewInteractionEntryV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewReplacementBody,
  type LocalPreviewInteractionPackageContentActionV1,
  type LocalPreviewInteractionSwitchActionV1,
} from '@daoyuan/previewer/view-model';

import type { FailedRead } from '../detail-read';
import { DetailFailure } from '../DetailFailure';
import { LocalPreviewEntryContentDiff, type LocalPreviewEntryContentLoaders } from '../LocalPreviewEntryContentDiff';
import { enabledLabel, entryAdjusted, entryFacts, entryKindLabel, entryTitle } from '../entry-presentation';
import { localPreviewNodeLabelText } from '../node-label-text';
import { highlightConfigurationMatch } from '../configuration-search';
import { ConfigurationReplacementChanges } from './ConfigurationReplacementChanges';
import { replacementNote, replacementState, type EntryReplacement } from './replacement-presentation';
import styles from './configuration.module.css';

/** Entries per page in the inspector's compact list. */
const ENTRY_PAGE_SIZE = 6;

type DetailState =
  | Readonly<{ requestKey: string; status: 'loading' }>
  | Readonly<{ requestKey: string; status: 'ready'; node: LocalPreviewInteractionNodeV1 }>
  | Readonly<{ requestKey: string }> & FailedRead;

/** A built-in or package entry that in-place replacements patch, by its owner and stable entry ID. */
type ConfigurationReplacementTarget = Readonly<LocalPreviewReplacementBody['target']>;

/** What an item's details load and change through the preview session. */
export interface ConfigurationDetailActions {
  /** The session replaces this snapshot on import or readback, independently of ordinary edits. */
  baseline?: number;
  revision: number;
  checking?: boolean;
  applySwitchAction(action: LocalPreviewInteractionSwitchActionV1): Promise<LocalPreviewActionResult>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<LocalPreviewActionResult>;
  /**
   * Plans restoring the expected content of patched entries, or the original of unpatched built-in ones, whose
   * captured content differs, as an undoable adjustment that the next save writes. Their switches and the installation stay as they are.
   */
  restoreReplacementTargets(targets: readonly ConfigurationReplacementTarget[]): Promise<LocalPreviewActionResult>;
  loadNodeDetail(
    request: Readonly<{ nodeKind: LocalPreviewInteractionNodeV1['kind']; ownerId: string }>,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionNodeV1>;
  entryContent: LocalPreviewEntryContentLoaders;
  setPackageIntent(packageId: string, intent: PackageIntent): Promise<LocalPreviewActionResult>;
}

export type ConfigurationEntryGroup = LocalPreviewInteractionNodeV1['entryGroups'][number];

export type ConfigurationItemSelection = Readonly<{
  detail: ReturnType<typeof useConfigurationDetail>['detail'];
  group?: ConfigurationEntryGroup | undefined;
  node: LocalPreviewGraphNodeViewModelV1;
  /** An entry to open the list at, such as the one a check names. */
  entryId?: string | undefined;
}>;

export type ConfigurationDetailControls = Omit<ConfigurationDetailActions, 'baseline' | 'revision' | 'loadNodeDetail'>;

type ConfigurationItemDetailProps = ConfigurationDetailControls & ConfigurationItemSelection & Readonly<{
  /** Relations, drawn between the item's actions and its entries. */
  relations: ReactNode;
  /** The entries a check names, which explains why one of them could not change. */
  entryChecks: ReadonlySet<string>;
  onShowChecks(entryId: string): void;
  /** A phone sheet shows Relations or Entries under one segmented control, seven entries to a page. */
  variant?: 'inspector' | 'sheet';
}>;

type EntryOwner = Extract<LocalPreviewInteractionSwitchActionV1, { kind: 'set-entry-enabled' }>['owner'];

/** The switch owner of an item's entries: the card's core, or a package. */
function entryOwner(node: Pick<LocalPreviewInteractionNodeV1, 'kind' | 'ownerId'>): EntryOwner {
  return node.kind === 'core'
    ? { kind: 'core', id: DAOYUAN_CORE_ID }
    : { kind: 'package', id: node.ownerId };
}

/** Paging and filtering within the selected item or entry group. */
type EntryFilter = Readonly<{
  adjusted: boolean;
  page: number;
  /** Shows the page this entry is on, until the list is filtered or paged. */
  entryId?: string | undefined;
}>;

function focusEntry(element: HTMLElement | null): void {
  element?.scrollIntoView?.({ block: 'nearest' });
  element?.focus({ preventScroll: true });
}

function runtimeLabel(status: LocalPreviewInteractionNodeV1['runtimeStatus']['next'], t: ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>) {
  if (status === 'enabled') return t('all_enabled');
  if (status === 'mixed') return t('partly_enabled');
  if (status === 'disabled') return t('all_disabled');
  return t('unconfirmed');
}

/**
 * An entry's state in the boards' words: "Off → On", "Enabled → Disabled", "Absent → Enabled", "Enabled → Remove",
 * "Local → Original" and "Enabled, not running: character scripts are off"; other facts as the shipped inspector words
 * them, and an unchanged entry's switch state.
 */
function entryLine(
  entry: LocalPreviewInteractionEntryV1,
  facts: ReturnType<typeof entryFacts>,
  t: ReturnType<typeof useTranslations<keyof typeof configurationWorkbenchMessages.en>>,
  explorerT: ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>,
): string {
  const { installed, next } = entry.enabled;
  if (facts[0]?.summary) return enabledLabel(next, explorerT);
  const parts: string[] = [];
  if (installed !== next) {
    if (installed === false && next === true) parts.push(t('entry.offOn'));
    else if (installed === null) parts.push(`${t('adjustments.absent')} → ${enabledLabel(next, explorerT)}`);
    else if (next === null) parts.push(`${enabledLabel(installed, explorerT)} → ${t('adjustments.remove')}`);
    else parts.push(`${enabledLabel(installed, explorerT)} → ${enabledLabel(next, explorerT)}`);
  }
  const content = entry.content;
  if (!entry.replacesLocalContent && content.installedStatus !== content.nextStatus && content.nextStatus === 'exact') {
    parts.push(t('adjustments.localToOriginal'));
  }
  if (entry.notRunning) parts.push(t('entry.notRunning'));
  if (!parts.length) {
    for (const fact of facts) if (!fact.localEdit) parts.push(fact.value);
  }
  return parts.join(' · ');
}

type ExplorerT = ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>;

/** A patched entry's providers in merge order, by name and exact version. */
function replacementProviders(replacement: EntryReplacement, explorerT: ExplorerT) {
  return replacement.providers.map(({ label, version }) => ({
    name: localPreviewNodeLabelText(label, explorerT),
    version: `v${version}`,
  }));
}

/**
 * Checks, conflict notes and entry details share one pending action and one result per surface. A failure stands
 * beside the control that started it, by its operation ID, until the next action.
 */
export function useConfigurationAction(disabled = false, onApplied?: () => void) {
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<Readonly<{ operationId: string; announced: boolean }> | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  // A button loses focus while it is disabled for its own action: give it back once it can take it.
  useEffect(() => {
    const control = trigger.current;
    if (pending !== null || control === null) return;
    const lost = control.isConnected && document.activeElement === document.body;
    if (lost && control.matches(':disabled')) return;
    trigger.current = null;
    if (lost) control.focus({ preventScroll: true });
  });
  const run = useCallback((operationId: string, operation: () => Promise<LocalPreviewActionResult>, success?: string): Promise<void> => {
    if (pending !== null || disabled) return Promise.resolve();
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPending(operationId);
    setMessage(null);
    setFailed(null);
    return runPromise(portStep(operation).pipe(
      Effect.match({
        onSuccess: (applied) => {
          if (applied) {
            onApplied?.();
            setMessage(success ?? null);
          } else if (applied === false) setFailed({ operationId, announced: true });
        },
        // Nothing reported this one.
        onFailure: () => setFailed({ operationId, announced: false }),
      }),
      Effect.ensuring(Effect.sync(() => setPending(null))),
    ));
  }, [disabled, onApplied, pending]);
  const failureOf = (operationId: string, check?: ReactNode): ReactNode => (failed?.operationId !== operationId ? null : (
    <p className={styles.actionFailure} role={failed.announced ? undefined : 'alert'}>
      {explorerT('the_adjustment_was_not_applied')}
      {check}
    </p>
  ));
  return { pending, busy: disabled || pending !== null, failureOf, message, run };
}

/** Actions on the item itself; an entry's own actions run under its entry ID. */
const ITEM_ACTION = 'item';

function useDetailActions(
  checking: boolean,
  applySwitchAction: ConfigurationDetailActions['applySwitchAction'],
  onApplied?: () => void,
) {
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const { pending, busy, failureOf, message, run } = useConfigurationAction(checking, onApplied);
  const entrySwitch = useCallback((owner: EntryOwner, entryId: string, name: string, enabled: boolean | null, disabled: boolean) => {
    return (
      <button
        aria-checked={enabled === true}
        aria-label={explorerT('value_toggle', { value1: name })}
        className={styles.miniSwitch}
        disabled={disabled || enabled === null}
        onClick={() => void run(
          entryId,
          () => applySwitchAction({ kind: 'set-entry-enabled', owner, entryId, enabled: !enabled }),
          enabled ? explorerT('entry_disabled') : explorerT('entry_enabled'),
        )}
        role="switch"
        type="button"
      />
    );
  }, [applySwitchAction, explorerT, run]);

  const feedback = (
    <>
      <p aria-live="polite" className={styles.iacts__message}>
        {pending !== null ? explorerT('applying_adjustments') : checking ? explorerT('updating_preview') : message}
      </p>
      {failureOf(ITEM_ACTION)}
    </>
  );
  return { busy, failureOf, feedback, run, entrySwitch };
}

export function BundleDetail({ bundle, title, mutationDisabled, checking = false, setPackageIntent, applySwitchAction }: Pick<
  ConfigurationDetailActions, 'checking' | 'setPackageIntent' | 'applySwitchAction'
> & Readonly<{ bundle: LocalPreviewBundle; title: string; mutationDisabled: boolean }>) {
  const { busy, failureOf, feedback, run, entrySwitch } = useDetailActions(checking, applySwitchAction);
  const t = useTranslations(configurationWorkbenchMessages);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  // A pinned search can be edited from the bottom of the list. Reveal the new first row without stealing focus.
  const revealFirstResult = useCallback((element: HTMLElement | null) => {
    if (query || search.current?.matches(':focus')) element?.scrollIntoView?.({ block: 'nearest' });
  }, [query]);
  const { packageId, installed, entries } = bundle;
  const managed = packageId === injectionId;
  const disabled = busy || mutationDisabled;
  // A keystroke only changes the matching labels. Keep the core controls and search keys for this bundle.
  const rows = useMemo(() => {
    const owner: EntryOwner = { kind: 'core', id: DAOYUAN_CORE_ID };
    return entries.map(({ entryId, name, enabled, editable }) => {
      const label = entries.length === 1 && name === title ? t('bundle.script') : name;
      return {
        entryId, name,
        keys: configurationSearchKeys(label, entryId),
        control: !managed && entrySwitch(owner, entryId, label, installed ? enabled : null, disabled || !editable),
      };
    });
  }, [disabled, entries, entrySwitch, installed, managed, t, title]);
  const needle = normalizeConfigurationSearchText(query.trim());
  const visible = [];
  for (const { entryId, name, keys, control } of rows) {
    const result = needle ? matchConfigurationText(keys, needle, entryId) : undefined;
    if (result === null) continue;
    visible.push(
      <li className={styles.ent} data-bundle="" key={entryId} ref={visible.length ? undefined : revealFirstResult}>
        <span className={styles.ent__name} title={name}>
          {result?.byAlias
            ? <>{keys.title}<code>{highlightConfigurationMatch(entryId, result.match)}</code></>
            : highlightConfigurationMatch(keys.title, result?.match ?? null)}
        </span>
        {control}
        {failureOf(entryId)}
      </li>,
    );
  }
  const heading = t('inspector.entries', { count: entries.length });
  const installation = t(installed ? 'bundle.installed' : 'status.install');
  const summary = needle ? t('bundle.matches', { count: visible.length, total: entries.length })
    : installed && !managed && entries.length > 1
      ? t('entryGroup.enabled', { enabled: entries.reduce((count, entry) => count + Number(entry.enabled), 0), total: entries.length })
      : heading;
  return (
    <>
      <div className={styles.bundleTools}>
        <button
          aria-checked={installed}
          aria-label={t('bundle.install', { name: title })}
          className={styles.switch}
          disabled={disabled}
          onClick={() => void run(
            ITEM_ACTION,
            () => setPackageIntent(packageId, { operation: installed ? 'remove' : 'add-unlocked' }),
            t(installed ? 'bundle.removing' : 'bundle.adding'),
          )}
          role="switch"
          title={installation}
          type="button"
        >
          <i aria-hidden="true" />
          <span>{installation}</span>
        </button>
        <span aria-live="polite" className={styles.bundleCount} data-filtered={!!needle}>{summary}</span>
        {entries.length > 1 && (
          <InputGroup aria-label={t('bundle.search')} className={styles.searchField}>
            {!query && <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>}
            <InputGroupInput
              aria-keyshortcuts={query ? 'Escape' : undefined}
              aria-label={t('bundle.search')}
              onChange={event => setQuery(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                setQuery('');
              }}
              placeholder={t('bundle.searchHint')}
              ref={search}
              title={t('bundle.search')}
              type="search"
              value={query}
            />
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label={t('bundle.clearSearch')}
                  onClick={() => {
                    setQuery('');
                    search.current?.focus();
                  }}
                  size="icon-xs"
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        )}
      </div>
      {feedback}
      {managed && <p className={styles.muted}>{t('bundle.managed')}</p>}
      {visible.length ? (
        <ul aria-label={heading} className={styles.ents}>{visible}</ul>
      ) : <p className={styles.muted} ref={revealFirstResult}>{t('list.empty')}</p>}
    </>
  );
}

/**
 * The map and inspector share the selected item's one detail request. A new revision keeps the previous
 * detail visible but read-only until the refreshed switches and group counts arrive.
 */
export function useConfigurationDetail(
  graphNode: LocalPreviewGraphNodeViewModelV1 | null,
  { baseline, revision, checking, loadNodeDetail, entryContent: { reportFailure } }: Pick<
    ConfigurationDetailActions, 'baseline' | 'revision' | 'checking' | 'loadNodeDetail' | 'entryContent'
  >,
) {
  const nodeId = graphNode?.nodeId;
  const nodeKind = graphNode?.kind;
  const ownerId = graphNode?.ownerId;
  const requestKey = `${revision}\u0000${nodeId}`;
  // IDs can repeat on a replacement card. Retain titles across edits, never across snapshot imports.
  const empty = (): {
    baseline: typeof baseline;
    state: DetailState;
    loadedEntries: ReadonlyMap<string, readonly ConfigurationEntryTitleV1[]>;
  } => ({
    baseline,
    state: { requestKey, status: 'loading' },
    loadedEntries: new Map(),
  });
  const [cache, setCache] = useState(empty);
  if (cache.baseline !== baseline) setCache(empty());
  const { state, loadedEntries } = cache;
  const retry = useCallback(() => setCache(current => (
    current.state.status === 'failed' ? { ...current, state: { ...current.state, retrying: true } } : current
  )), []);
  const visible: DetailState = state.requestKey === requestKey || (state.status === 'ready' && state.node.nodeId === nodeId)
    ? state
    : { requestKey, status: 'loading' };

  const failed = visible.status === 'failed' && !visible.retrying;
  const settled = cache.baseline === baseline && state.requestKey === requestKey && (state.status === 'ready' || failed);
  if (checking && failed) retry();
  useScopedEffect(() => (checking || settled || !nodeKind || !ownerId ? undefined : Effect.tryPromise({
    try: (signal) => loadNodeDetail({ nodeKind, ownerId }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (node) => {
      const titles = node.entries.map(entry => ({ entryId: entry.entryId, kind: entry.kind, title: entryTitle(entry) }));
      setCache(current => ({
        baseline, state: { requestKey, status: 'ready', node },
        loadedEntries: new Map(current.loadedEntries).set(node.nodeId, titles),
      }));
    },
    onFailure: (error) => {
      const report = reportFailure(error);
      // A newer action replaced this read; the check it started reads again.
      if (report !== null) setCache(current => ({ ...current, state: { requestKey, status: 'failed', report, retrying: false } }));
    },
  }))), [baseline, checking, settled, nodeKind, ownerId, loadNodeDetail, reportFailure, requestKey]);

  return {
    loadedEntries,
    detail: { visible, refreshing: visible.requestKey !== requestKey, retry },
  };
}

type ItemCommand = Readonly<{
  icon: LucideIcon;
  label: string;
  name?: string;
  tone?: 'gold' | 'danger';
  disabled: boolean;
  onSelect(): void;
}>;

function ItemAction({ icon: Icon, label, name = label, tone, disabled, onSelect }: ItemCommand) {
  return (
    <Tooltip>
      <Button asChild disabled={disabled} onClick={onSelect} size="icon-sm" variant={tone === 'danger' ? 'destructive' : 'outline'}>
        <TooltipTrigger aria-label={name} type="button">
          <Icon aria-hidden="true" />
        </TooltipTrigger>
      </Button>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ItemCommands({ sheet, title, commands }: Readonly<{
  sheet: boolean;
  title: string;
  commands: readonly ItemCommand[];
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const [open, setOpen] = useState(false);
  if (!commands.length) return null;
  const label = t('inspector.actions');
  const trigger = (
    <Button aria-label={label} size="icon-sm" title={label} type="button" variant="outline">
      <MoreHorizontal aria-hidden="true" />
    </Button>
  );
  const list = (
    <div className={styles.itemCommands}>
      {commands.map(({ icon: Icon, label, name, tone, disabled, onSelect }) => (
        <button
          aria-label={name}
          data-tone={tone}
          disabled={disabled}
          key={label}
          onClick={() => {
            setOpen(false);
            onSelect();
          }}
          type="button"
        >
          <Icon aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
  return sheet ? (
    <Drawer open={open} onOpenChange={setOpen} noBodyStyles>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent aria-describedby={undefined} className={styles.itemDrawer}>
        <DrawerHeader><DrawerTitle>{title}</DrawerTitle></DrawerHeader>
        {list}
      </DrawerContent>
    </Drawer>
  ) : (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" aria-label={label} className="w-fit min-w-44 p-1.5" sideOffset={6}>
        {list}
      </PopoverContent>
    </Popover>
  );
}

/** The inspector's actions and entries, scoped to the selected group when one is open. */
export function ConfigurationItemDetail({
  node: graphNode,
  entryId: openedEntryId,
  relations,
  detail: { visible, refreshing, retry },
  entryChecks,
  onShowChecks,
  group,
  checking = false,
  entryContent,
  applySwitchAction,
  applyPackageContentAction,
  setPackageIntent,
  restoreReplacementTargets,
  variant = 'inspector',
}: ConfigurationItemDetailProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const sheet = variant === 'sheet';
  const [sheetTab, setSheetTab] = useState<'relations' | 'entries'>(openedEntryId === undefined ? 'relations' : 'entries');
  const entryPageSize = sheet ? 7 : ENTRY_PAGE_SIZE;
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const [filter, setFilter] = useState<EntryFilter>({ adjusted: false, page: 0, entryId: openedEntryId });
  const [openDiff, setOpenDiff] = useState<{ nodeId: string; entryId: string; kind: 'content' | 'patches' | 'restore' } | null>(null);
  const { busy, failureOf, feedback, run, entrySwitch } = useDetailActions(checking, applySwitchAction, () => setOpenDiff(null));
  const filterId = useId();

  if (visible.status !== 'ready') {
    return (
      <>
        {relations}
        {visible.status === 'loading' ? (
          <p className={styles.muted} role="status">{explorerT('loading_details')}</p>
        ) : (
          <DetailFailure
            className={styles.muted}
            failure={visible}
            message={explorerT('details_could_not_be_loaded')}
            onRetry={retry}
          />
        )}
      </>
    );
  }

  const { node } = visible;
  const title = localPreviewNodeLabelText(node.label, explorerT);
  const disabled = busy || refreshing;
  const installedVersion = node.kind === 'package' ? node.versions.installed : null;
  const owner = entryOwner(node);
  // Patch notes and changes name the core as such, whatever its registered title.
  const patchOwner = node.kind === 'core' ? explorerT('node.core') : title;
  // The core is the card itself: its entries switch one by one or by Entry Group, never as a whole.
  const switchable = node.kind === 'package' && node.editable && node.runtimeStatus.next !== null && node.runtimeStatus.next !== 'unknown';
  const runtime = node.runtimeStatus.next;
  const checked = runtime === 'enabled' ? 'true' : runtime === 'mixed' ? 'mixed' : 'false';

  const adjustedOnly = filter.adjusted;
  const groupMembers = group && new Set(group.memberEntryIds);
  const entries = groupMembers ? node.entries.filter(entry => groupMembers.has(entry.entryId)) : node.entries;
  const adjustedEntries = entries.filter(entryAdjusted);
  const listed = adjustedOnly ? adjustedEntries : entries;
  const pageCount = Math.max(1, Math.ceil(listed.length / entryPageSize));
  const openedIndex = filter.entryId !== undefined
    ? listed.findIndex(({ entryId }) => entryId === filter.entryId) : -1;
  const page = Math.min(openedIndex >= 0 ? Math.floor(openedIndex / entryPageSize) : filter.page, pageCount - 1);
  const shown = listed.slice(page * entryPageSize, (page + 1) * entryPageSize);
  const setPage = (next: number) => setFilter({ adjusted: adjustedOnly, page: next });
  const diffEntryId = openDiff?.nodeId === node.nodeId ? openDiff.entryId : null;
  const patchedEntries = entries.filter(({ replacement }) => replacement !== null);
  const restorableTargets = node.kind === 'core'
    ? patchedEntries.flatMap(({ replacement }) => replacement?.canRestore ? [replacement.target] : [])
    : [];
  // Changing which patches apply rewrites each patched entry from its published original.
  const rewritten = node.kind === 'core'
    ? patchedEntries.filter(({ replacement }) => replacement?.change !== 'preserved').length
    : node.patches.filter(({ change }) => change !== 'preserved').length;

  const renderActions = () => {
    if (group) {
      const batch = (action: Extract<LocalPreviewInteractionSwitchActionV1, { kind: 'apply-entry-group' }>['action'], success: string) => {
        void run(
          ITEM_ACTION,
          () => applySwitchAction({ kind: 'apply-entry-group', groupId: group.id, action }),
          success,
        );
      };
      return (
        <div className={styles.groupActions}>
          <p data-tone={group.unavailableEntryIds.length > 0 ? 'warn' : 'muted'}>
            {[
              t('entryGroup.enabled', { enabled: group.enabledCount, total: group.totalCount }),
              group.unavailableEntryIds.length > 0 ? t('entryGroup.unavailable', { count: group.unavailableEntryIds.length }) : null,
            ].filter(Boolean).join(' · ')}
          </p>
          <div className={styles.iacts}>
            <ItemAction
              icon={ListChecks}
              label={t('entryGroup.enableAll')}
              disabled={disabled || !group.canEnableAll}
              onSelect={() => batch('enable-all', t('entryGroup.enabledAll'))}
            />
            <ItemAction
              icon={ListX}
              label={t('entryGroup.disableAll')}
              disabled={disabled || !group.canDisableAll}
              onSelect={() => batch('disable-all', t('entryGroup.disabledAll'))}
            />
            <ItemAction
              icon={RotateCcw}
              label={t('entryGroup.restoreDefaults')}
              disabled={disabled || !group.canRestoreDefaults}
              onSelect={() => batch('restore-defaults', t('entryGroup.defaultsRestored'))}
            />
          </div>
        </div>
      );
    }
    const commands: ItemCommand[] = [];
    if (node.canResetSwitchDefaults) {
      commands.push({
        icon: RotateCcw,
        label: explorerT('restore_default_toggle'),
        name: explorerT('restore_value_default_toggle', { value1: title }),
        disabled,
        onSelect: () => void run(
          ITEM_ACTION,
          () => applySwitchAction({ kind: 'reset-node-switch-defaults', target: owner }),
          explorerT('default_toggle_restored'),
        ),
      });
    }
    const update = graphNode.availableUpdateVersion;
    if (node.kind === 'package' && update !== null) {
      commands.push({
        icon: ArrowUpCircle,
        label: explorerT('update_to_v') + update,
        tone: 'gold',
        disabled: disabled || !node.canChangeMembership,
        onSelect: () => void run(
          ITEM_ACTION,
          () => setPackageIntent(node.ownerId, { operation: 'pin', version: update }),
          explorerT('update_to_vvalue_prepared', { value1: update }),
        ),
      });
    }
    const version = node.versions.next;
    if (node.kind === 'package' && node.membership.next && version !== null && (node.hardPinned || node.canPinVersion)) {
      commands.push({
        icon: node.hardPinned ? PinOff : Pin,
        label: node.hardPinned ? explorerT('unlock') : t('inspector.lockVersion'),
        name: explorerT(node.hardPinned ? 'unpin_vvalue' : 'pin_vvalue', { value1: version }),
        disabled,
        onSelect: () => void run(
          ITEM_ACTION,
          () => setPackageIntent(node.ownerId, node.hardPinned ? { operation: 'add-unlocked' } : { operation: 'pin', version }),
          node.hardPinned ? explorerT('unlocked') : explorerT('vvalue_pinned', { value1: version }),
        ),
      });
    }
    if (node.kind === 'core' && patchedEntries.length > 0) {
      commands.push({
        icon: ArchiveRestore,
        label: t('replacement.restoreLocalEdits'),
        tone: 'danger',
        disabled: disabled || restorableTargets.length === 0,
        onSelect: () => void run(
          ITEM_ACTION,
          () => restoreReplacementTargets(restorableTargets),
          t('replacement.restorePlanned'),
        ),
      });
    }
    if (node.kind === 'package' && node.canRestoreAllOriginal) {
      commands.push({
        icon: ArchiveRestore,
        label: explorerT('restore_all'),
        tone: 'danger',
        disabled,
        onSelect: () => void run(
          ITEM_ACTION,
          () => installedVersion === null
            ? Promise.resolve(false)
            : applyPackageContentAction(node.ownerId, installedVersion, { kind: 'restore-package-original' }),
          explorerT('readable_modified_content_restored'),
        ),
      });
    }
    return (
      <div className={styles.itemToolbar}>
        <button
          aria-checked={checked}
          aria-label={explorerT('value_toggle', { value1: title })}
          className={styles.switch}
          disabled={!switchable || disabled}
          onClick={() => {
            const enable = runtime === 'disabled';
            void run(
              ITEM_ACTION,
              () => applySwitchAction({ kind: 'set-owner-activation', target: { kind: 'package', id: node.ownerId }, enabled: enable }),
              enable ? explorerT('enabled') : explorerT('disabled'),
            );
          }}
          role="switch"
          type="button"
        >
          <i aria-hidden="true" />
          {runtimeLabel(runtime, explorerT)}
        </button>
        {node.kind === 'package' && node.canChangeMembership && (
          node.hardExcluded ? (
            <ItemAction
              icon={Undo2}
              label={explorerT('keep')}
              disabled={disabled}
              onSelect={() => void run(
                ITEM_ACTION,
                () => setPackageIntent(node.ownerId, { operation: 'clear' }),
                explorerT('current_installation_retained'),
              )}
            />
          ) : (
            <ItemAction
              icon={node.membership.installed ? Trash2 : X}
              label={node.membership.installed ? t('inspector.remove') : explorerT('cancel_pending_installation')}
              name={node.membership.installed ? explorerT('remove_value', { value1: title }) : undefined}
              disabled={disabled}
              onSelect={() => {
                const installed = node.membership.installed;
                void run(
                  ITEM_ACTION,
                  () => setPackageIntent(node.ownerId, installed ? { operation: 'remove' } : { operation: 'clear' }),
                  installed ? explorerT('removal_of_this_extension_prepared') : explorerT('installation_cancelled'),
                );
              }}
              tone="danger"
            />
          )
        )}
        <ItemCommands sheet={sheet} title={title} commands={commands} />
      </div>
    );
  };

  return (
    <>
      <TooltipProvider delayDuration={300}>{renderActions()}</TooltipProvider>
      {feedback}
      {!group && rewritten > 0 ? (
        <div className={styles.note} data-tone="gold">
          <p>{t(node.kind === 'core' ? 'replacement.rewriteWarning' : 'replacement.providerRewriteWarning', { count: rewritten })}</p>
        </div>
      ) : null}
      {!group && node.notice ? (
        <div className={styles.note} data-tone="muted">
          <p>
            {[
              node.notice.unusedAutomaticPackage ? explorerT('node.notice.unusedAutomaticPackage', { name: title }) : null,
              node.notice.openingPresetCount > 0 ? explorerT('node.notice.openingPresets', { count: node.notice.openingPresetCount }) : null,
            ].filter(Boolean).join(explorerT('node.notice.separator'))}
          </p>
        </div>
      ) : null}
      {sheet && !group ? (
        <div aria-label={title} className="c-segmented c-segmented--fill" role="tablist">
          {(['relations', 'entries'] as const).map((candidate) => (
            <button
              aria-selected={sheetTab === candidate}
              className="c-segmented__item"
              key={candidate}
              onClick={() => setSheetTab(candidate)}
              role="tab"
              type="button"
            >
              {candidate === 'relations' ? t('inspector.relations') : t('inspector.entries', { count: node.entries.length })}
            </button>
          ))}
        </div>
      ) : null}
      {!sheet || sheetTab === 'relations' ? relations : null}
      {node.patches.length > 0 && (!sheet || sheetTab === 'entries') ? (
        <section aria-labelledby={`${filterId}-patches`} className={styles.section} data-variant={variant}>
          <div className={styles.section__head}>
            <h4 id={`${filterId}-patches`}>{t('replacement.heading', { count: node.patches.length })}</h4>
          </div>
          <ul aria-labelledby={`${filterId}-patches`} className={styles.ents}>
            {node.patches.map((patch) => (
              <li className={styles.ent} key={patch.entryId}>
                <span className={styles.ent__kind}>{t('replacement.kind')}</span>
                <span className={styles.ent__main}>
                  <span className={styles.ent__name} title={patch.entryId}>
                    {t('replacement.target', {
                      owner: localPreviewNodeLabelText(patch.targetLabel, explorerT),
                      entryId: patch.target.entryId,
                    })}
                  </span>
                  <span className={styles.ent__sub} data-tone={patch.status === 'merged' || patch.status === 'original' ? 'muted' : 'warn'}>
                    {[
                      t(`replacement.status.${patch.status}`),
                      patch.providerCount > 1 ? t('replacement.providers', { count: patch.providerCount }) : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby={filterId} className={styles.section} data-variant={variant} hidden={!group && sheet && sheetTab !== 'entries'}>
        <div className={styles.section__head}>
          <h4 id={filterId}>{t('inspector.entries', { count: entries.length })}</h4>
          <span className={styles.spacer} />
          {entries.length > 0 ? (
            <div aria-label={t('inspector.entriesShown')} className={styles.seg} role="group">
              <button
                aria-pressed={!adjustedOnly}
                onClick={() => setFilter({ adjusted: false, page: 0 })}
                type="button"
              >
                {t('inspector.entriesAll')}
              </button>
              <button
                aria-pressed={adjustedOnly}
                onClick={() => setFilter({ adjusted: true, page: 0 })}
                type="button"
              >
                {t('inspector.entriesAdjusted', { count: adjustedEntries.length })}
              </button>
            </div>
          ) : null}
        </div>
        {listed.length === 0 ? (
          <p className={styles.muted}>{explorerT('no_entries_to_adjust')}</p>
        ) : (
          <ul aria-labelledby={filterId} className={styles.ents}>
            {shown.map((entry) => {
              const name = entryTitle(entry);
              const facts = entryFacts(entry, explorerT);
              const localEdit = facts.find(fact => fact.localEdit);
              const sub = entryLine(entry, facts, t, explorerT);
              const restorable = node.kind === 'package' && entry.content.canRestoreOriginal;
              const { replacement } = entry;
              const restorableEdits = replacement?.canRestore === true;
              const combined = replacement?.status === 'merged' && (entry.kind === 'worldbook' || entry.kind === 'character');
              const openKind = diffEntryId === entry.entryId ? openDiff?.kind : undefined;
              const bodyOpen = combined && openKind === 'patches';
              const { originalRestore } = entry;
              // What the next save writes over the local edit: the original, with the active patches applied.
              const restoring = originalRestore?.pending ? originalRestore.target
                : replacement?.restorePending ? replacement.target : null;
              const restoreOpen = restoring !== null && openKind === 'restore';
              const patchState = replacement && replacementState(replacement);
              const providers = replacement ? replacementProviders(replacement, explorerT) : [];
              const moreProviders = replacement ? replacement.providerCount - replacement.providers.length : 0;
              const note = replacement && replacementNote(replacement, { name: patchOwner, version: node.versions.next }, combined, t);
              const diffOpen = openKind === 'content' && installedVersion !== null;
              return (
                <li
                  className={styles.ent}
                  key={entry.entryId}
                  {...(openedIndex >= 0 && entry.entryId === filter.entryId ? { ref: focusEntry, tabIndex: -1 } : {})}
                >
                  <span className={styles.ent__kind}>{entryKindLabel(entry.kind, explorerT)}</span>
                  <span className={styles.ent__main}>
                    <span className={styles.ent__name} title={entry.entryId}>{name}</span>
                    {sub && (
                      <span className={styles.ent__sub} data-tone={entry.notRunning ? 'warn' : facts[0]?.summary ? 'muted' : 'gold'}>{sub}</span>
                    )}
                    {replacement === null ? null : (
                      <>
                        {patchState === null && providers.length === 0 ? null : (
                          <span className={styles.ent__status}>
                            {patchState === null ? null : (
                              <span className={styles.state} data-tone={patchState.tone}>{t(patchState.label)}</span>
                            )}
                            {providers.map(({ name: provider, version }, index) => (
                              <span className={styles.ent__by} key={index}>{provider}<code>{version}</code></span>
                            ))}
                            {moreProviders > 0 ? (
                              <span className={styles.ent__by}>{t('replacement.moreProviders', { count: moreProviders })}</span>
                            ) : null}
                          </span>
                        )}
                        {note ? <span className={styles.ent__note}>{note}</span> : null}
                      </>
                    )}
                  </span>
                  <span className={styles.ent__controls}>
                    {localEdit && (
                      <HelpHint icon={<Pencil />} label={localEdit.value} size="compact">
                        {localEdit.value}
                      </HelpHint>
                    )}
                    {entrySwitch(owner, entry.entryId, name, entry.enabled.next, disabled || !entry.editable)}
                  </span>
                  {failureOf(entry.entryId, entryChecks.has(entry.entryId) ? (
                    <button onClick={() => onShowChecks(entry.entryId)} type="button">{t('inspector.showInChecks')}</button>
                  ) : null)}
                  {entry.canResetSwitchDefault || restorable || restorableEdits || originalRestore || restoring || combined || entry.content.detailAvailable ? (
                    <span className={styles.ent__acts}>
                      {entry.canResetSwitchDefault ? (
                        <button
                          disabled={disabled}
                          onClick={() => {
                            void run(
                              entry.entryId,
                              () => applySwitchAction({ kind: 'reset-entry-switch-default', owner, entryId: entry.entryId }),
                              explorerT('default_toggle_restored'),
                            );
                          }}
                          type="button"
                        >
                          {explorerT('restore_default_toggle')}
                        </button>
                      ) : null}
                      {restorable ? (
                        <button
                          data-tone="danger"
                          disabled={disabled}
                          onClick={() => {
                            void run(
                              entry.entryId,
                              () => installedVersion === null
                                ? Promise.resolve(false)
                                : applyPackageContentAction(node.ownerId, installedVersion, { kind: 'restore-entry-original', entryId: entry.entryId }),
                              explorerT('content_restored'),
                            );
                          }}
                          type="button"
                        >
                          {explorerT('restore_original')}
                        </button>
                      ) : null}
                      {restorableEdits ? (
                        <button
                          data-tone="danger"
                          disabled={disabled}
                          onClick={() => {
                            void run(
                              entry.entryId,
                              () => restoreReplacementTargets([replacement.target]),
                              t('replacement.restorePlanned'),
                            );
                          }}
                          type="button"
                        >
                          {t('replacement.restoreLocalEdits')}
                        </button>
                      ) : null}
                      {originalRestore?.pending === false ? (
                        <button
                          data-tone="danger"
                          disabled={disabled}
                          onClick={() => {
                            void run(
                              entry.entryId,
                              () => restoreReplacementTargets([originalRestore.target]),
                              t('restore.planned'),
                            );
                          }}
                          type="button"
                        >
                          {explorerT('restore_original')}
                        </button>
                      ) : null}
                      {restoring ? (
                        <button
                          aria-expanded={restoreOpen}
                          onClick={() => setOpenDiff(restoreOpen ? null : { nodeId: node.nodeId, entryId: entry.entryId, kind: 'restore' })}
                          type="button"
                        >
                          {t(restoreOpen ? 'replacement.hideChanges' : 'restore.showChanges')}
                        </button>
                      ) : null}
                      {combined ? (
                        <button
                          aria-expanded={bodyOpen}
                          onClick={() => setOpenDiff(bodyOpen ? null : { nodeId: node.nodeId, entryId: entry.entryId, kind: 'patches' })}
                          type="button"
                        >
                          {t(bodyOpen ? 'replacement.hideChanges' : 'replacement.showChanges')}
                        </button>
                      ) : null}
                      {entry.content.detailAvailable && installedVersion !== null ? (
                        <button
                          aria-expanded={diffOpen}
                          onClick={() => setOpenDiff(diffOpen ? null : { nodeId: node.nodeId, entryId: entry.entryId, kind: 'content' })}
                          type="button"
                        >
                          {explorerT('view_content_changes')}
                        </button>
                      ) : null}
                    </span>
                  ) : null}
                  {bodyOpen ? (
                    <div className={styles.ent__diff}>
                      <ConfigurationReplacementChanges
                        key={`body:${visible.requestKey}`}
                        loadDetail={entryContent.loadReplacementBody}
                        checking={checking}
                        reportFailure={entryContent.reportFailure}
                        onClose={() => setOpenDiff(null)}
                        providers={providers.map(({ name: provider, version }) => `${provider} ${version}`)}
                        target={replacement.target}
                        note={t('replacement.changesNote')}
                        title={t('replacement.changesTitle', { owner: patchOwner, version: node.versions.next ?? '' })}
                      />
                    </div>
                  ) : restoreOpen ? (
                    <div className={styles.ent__diff}>
                      <ConfigurationReplacementChanges
                        key={`restore:${visible.requestKey}`}
                        loadDetail={entryContent.loadRestoreChanges}
                        checking={checking}
                        reportFailure={entryContent.reportFailure}
                        note={t(replacement ? 'restore.patchedNote' : 'restore.note')}
                        onClose={() => setOpenDiff(null)}
                        providers={[]}
                        target={restoring}
                        title={t('restore.changesTitle', { name })}
                      />
                    </div>
                  ) : diffOpen && installedVersion !== null ? (
                    <div className={styles.ent__diff}>
                      <LocalPreviewEntryContentDiff
                        loadDetail={entryContent.loadEntryContent}
                        checking={checking}
                        reportFailure={entryContent.reportFailure}
                        onClose={() => setOpenDiff(null)}
                        key={visible.requestKey}
                        request={{ packageId: node.ownerId, version: installedVersion, entryId: entry.entryId }}
                        title={name}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {listed.length > entryPageSize ? (
          <div className={styles.pager}>
            <span>{t('list.range', {
              start: page * entryPageSize + 1,
              end: Math.min(listed.length, (page + 1) * entryPageSize),
              total: listed.length,
            })}</span>
            <button
              aria-label={t('inspector.previousPage')}
              className={styles.ibtn}
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
              type="button"
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              aria-label={t('inspector.nextPage')}
              className={styles.ibtn}
              disabled={page >= pageCount - 1}
              onClick={() => setPage(page + 1)}
              type="button"
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}
