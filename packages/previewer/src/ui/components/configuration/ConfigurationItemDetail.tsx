'use client';
import { InputGroup, InputGroupInput } from '@daoyuan/ui/input-group';
import { DAOYUAN_CORE_ID, injectionId } from '@daoyuan/content/workshop-identity';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import { Button } from '@daoyuan/ui/button';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useId, useState, type ReactNode } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  normalizeConfigurationSearchText,
  type LocalPreviewBundle,
  type LocalPreviewGraphNodeViewModelV1,
  type PackageIntent,
  type LocalPreviewInteractionEntryV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewReplacementBody,
  type LocalPreviewInteractionPackageContentActionV1,
  type LocalPreviewInteractionSwitchActionV1,
} from '@daoyuan/previewer/view-model';

import { DetailFailure } from '../DetailFailure';
import { LocalPreviewEntryContentDiff, type LocalPreviewEntryContentLoaders } from '../LocalPreviewEntryContentDiff';
import { enabledLabel, entryFacts, entryKindLabel, entryTitle } from '../entry-presentation';
import { localPreviewNodeLabelText } from '../node-label-text';
import { ConfigurationReplacementChanges } from './ConfigurationReplacementChanges';
import { replacementNote, replacementState, type EntryReplacement } from './replacement-presentation';
import styles from './configuration.module.css';

/** Entries per page in the inspector's compact list. */
const ENTRY_PAGE_SIZE = 6;

type DetailState =
  | Readonly<{ requestKey: string; status: 'loading' }>
  | Readonly<{ requestKey: string; status: 'ready'; node: LocalPreviewInteractionNodeV1 }>
  | Readonly<{ requestKey: string; status: 'failed'; report: string | null }>;

/** A built-in or package entry that in-place replacements patch, by its owner and stable entry ID. */
type ConfigurationReplacementTarget = Readonly<LocalPreviewReplacementBody['target']>;

/** What an item's details load and change through the preview session. */
export interface ConfigurationDetailActions {
  revision: number;
  checking?: boolean;
  applySwitchAction(action: LocalPreviewInteractionSwitchActionV1): Promise<boolean>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<boolean>;
  /**
   * Plans restoring the expected content of patched entries, or the original of unpatched built-in ones, whose
   * captured content differs, as an undoable adjustment that the next save writes. Their switches and the installation stay as they are.
   */
  restoreReplacementTargets(targets: readonly ConfigurationReplacementTarget[]): Promise<boolean>;
  loadNodeDetail(
    request: Readonly<{ nodeKind: LocalPreviewInteractionNodeV1['kind']; ownerId: string }>,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionNodeV1>;
  entryContent: LocalPreviewEntryContentLoaders;
  setPackageIntent(packageId: string, intent: PackageIntent): Promise<boolean>;
}

type ConfigurationItemDetailProps = ConfigurationDetailActions & Readonly<{
  node: LocalPreviewGraphNodeViewModelV1;
  /** An entry to open the list at, such as the one a check names. */
  entryId?: string | undefined;
  /** Relations, drawn between the item's actions and its entries. */
  relations: ReactNode;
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

/** An entry filter: every entry, the adjusted ones, or one Entry Group's members. */
type EntryFilter = Readonly<{
  nodeId: string;
  adjusted: boolean;
  groupId: string | null;
  page: number;
  /** Shows the page this entry is on, until the list is filtered or paged. */
  entryId?: string;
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

/** Whether an entry differs from what is installed or its original, which the Adjusted filter keeps. */
function entryAdjusted(entry: LocalPreviewInteractionEntryV1): boolean {
  const facts = entryFacts(entry);
  return !(facts.length === 1 && facts[0]?.summary === true);
}

/**
 * An entry's state in the boards' words: "Off → On", "Enabled → Disabled", "Absent → Enabled", "Enabled → Remove",
 * "Local → Original" and "Enabled, not running: character scripts are off"; other facts as the shipped inspector words
 * them, and an unchanged entry's switch state.
 */
function entryLine(
  entry: LocalPreviewInteractionEntryV1,
  adjusted: boolean,
  t: ReturnType<typeof useTranslations<keyof typeof configurationWorkbenchMessages.en>>,
  explorerT: ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>,
): string {
  const { installed, next } = entry.enabled;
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
  if (parts.length > 0) return parts.join(' · ');
  return adjusted
    ? entryFacts(entry, explorerT).map(({ value }) => value).join(' · ')
    : enabledLabel(next, explorerT);
}

type ExplorerT = ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>;

/** A patched entry's providers in merge order, by name and exact version. */
function replacementProviders(replacement: EntryReplacement, explorerT: ExplorerT) {
  return replacement.providers.map(({ label, version }) => ({
    name: localPreviewNodeLabelText(label, explorerT),
    version: `v${version}`,
  }));
}

function useDetailActions(
  checking: boolean,
  applySwitchAction: ConfigurationDetailActions['applySwitchAction'],
  onApplied?: () => void,
) {
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  function run(operationId: string, operation: () => Promise<boolean>, success: string): Promise<void> {
    if (pending !== null || checking) return Promise.resolve();
    setPending(operationId);
    setMessage(null);
    return runPromise(portStep(operation).pipe(
      Effect.match({
        onSuccess: (applied) => {
          if (applied) onApplied?.();
          setMessage(applied ? success : explorerT('the_adjustment_was_not_applied'));
        },
        // The session reports a failed action and shows its diagnostics above the workbench.
        onFailure: () => {
          setMessage(explorerT('the_adjustment_was_not_applied'));
        },
      }),
      Effect.ensuring(Effect.sync(() => setPending(null))),
    ));
  }

  function entrySwitch(owner: EntryOwner, entryId: string, name: string, enabled: boolean | null, disabled: boolean) {
    return (
      <button
        aria-checked={enabled === true}
        aria-label={explorerT('value_toggle', { value1: name })}
        className={styles.miniSwitch}
        disabled={disabled || enabled === null}
        onClick={() => void run(
          `entry-switch:${owner.id}:${entryId}`,
          () => applySwitchAction({ kind: 'set-entry-enabled', owner, entryId, enabled: !enabled }),
          enabled ? explorerT('entry_disabled') : explorerT('entry_enabled'),
        )}
        role="switch"
        type="button"
      />
    );
  }

  const feedback = (
    <p aria-live="polite" className={styles.iacts__message}>
      {pending !== null ? explorerT('applying_adjustments') : checking ? explorerT('updating_preview') : message}
    </p>
  );
  return { busy: checking || pending !== null, feedback, run, entrySwitch };
}

export function BundleDetail({ bundle, title, mutationDisabled, checking = false, setPackageIntent, applySwitchAction }: Pick<
  ConfigurationDetailActions, 'checking' | 'setPackageIntent' | 'applySwitchAction'
> & Readonly<{ bundle: LocalPreviewBundle; title: string; mutationDisabled: boolean }>) {
  const { busy, feedback, run, entrySwitch } = useDetailActions(checking, applySwitchAction);
  const t = useTranslations(configurationWorkbenchMessages);
  const [query, setQuery] = useState('');
  const { packageId, installed, entries } = bundle;
  const managed = packageId === injectionId;
  const needle = normalizeConfigurationSearchText(query.trim());
  const visible = needle ? entries.filter(entry => normalizeConfigurationSearchText(entry.name).includes(needle)) : entries;
  const heading = t('inspector.entries', { count: entries.length });
  return (
    <>
      <div className={styles.iacts}>
        <button
          aria-checked={installed}
          aria-label={t('bundle.install', { name: title })}
          className={styles.switch}
          disabled={busy || mutationDisabled}
          onClick={() => void run(
            packageId,
            () => setPackageIntent(packageId, { operation: installed ? 'remove' : 'add-unlocked' }),
            t(installed ? 'bundle.removing' : 'bundle.adding'),
          )}
          role="switch"
          type="button"
        >
          <i aria-hidden="true" />
          {t(installed ? 'bundle.installed' : 'bundle.absent')}
        </button>
      </div>
      {feedback}
      <section className={styles.section}>
        <div className={styles.section__head}>
          <h4>{heading}</h4>
          {installed && !managed && entries.length > 1 && (
            <span>{t('entryGroup.enabled', { enabled: entries.filter(entry => entry.enabled).length, total: entries.length })}</span>
          )}
        </div>
        {managed && <p className={styles.muted}>{t('bundle.managed')}</p>}
        {entries.length > 1 && (
          <InputGroup className={styles.searchField}>
            <InputGroupInput
              aria-label={t('list.filter', { title: heading })}
              onChange={event => setQuery(event.currentTarget.value)}
              placeholder={t('list.filter', { title: heading })}
              type="search"
              value={query}
            />
          </InputGroup>
        )}
        <ul className={styles.ents}>
          {visible.map(({ entryId, name, enabled, editable }) => {
            const label = entries.length === 1 && name === title ? t('bundle.script') : name;
            return (
              <li className={styles.ent} data-bundle="" key={entryId}>
                <span className={styles.ent__name} title={name}>{label}</span>
                {!managed && entrySwitch(
                  { kind: 'core', id: DAOYUAN_CORE_ID }, entryId, label, installed ? enabled : null, busy || mutationDisabled || !editable,
                )}
              </li>
            );
          })}
        </ul>
        {!visible.length && <p className={styles.muted}>{t('list.empty')}</p>}
      </section>
    </>
  );
}

/**
 * The selected item's actions and entries in the configuration inspector: the runtime switch and the package's own
 * actions in one row, then its entries as a compact list with their switches. It loads the item's detail as the
 * shipped inspector does, and runs the same adjustments.
 */
export function ConfigurationItemDetail({
  node: graphNode,
  entryId: openedEntryId,
  relations,
  revision,
  checking = false,
  loadNodeDetail,
  entryContent,
  applySwitchAction,
  applyPackageContentAction,
  setPackageIntent,
  restoreReplacementTargets,
  variant = 'inspector',
}: ConfigurationItemDetailProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const { locale } = useLocale();
  const sheet = variant === 'sheet';
  const [sheetTab, setSheetTab] = useState<'relations' | 'entries'>(openedEntryId === undefined ? 'relations' : 'entries');
  const entryPageSize = sheet ? 7 : ENTRY_PAGE_SIZE;
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const requestKey = `${revision}\u0000${graphNode.nodeId}`;
  const [state, setState] = useState<DetailState>({ requestKey, status: 'loading' });
  const [filter, setFilter] = useState<EntryFilter>(openedEntryId === undefined
    ? { nodeId: '', adjusted: false, groupId: null, page: 0 }
    : { nodeId: graphNode.nodeId, adjusted: false, groupId: null, page: 0, entryId: openedEntryId });
  const [openDiff, setOpenDiff] = useState<{ nodeId: string; entryId: string; kind: 'content' | 'patches' | 'restore' } | null>(null);
  const { busy, feedback, run, entrySwitch } = useDetailActions(checking, applySwitchAction, () => setOpenDiff(null));
  const filterId = useId();

  // A new revision keeps the loaded detail of the same item on screen while it reloads.
  const visible: DetailState = state.requestKey === requestKey
    ? state
    : state.status === 'ready' && state.node.nodeId === graphNode.nodeId
      ? state
      : { requestKey, status: 'loading' };
  const refreshing = visible.status === 'ready' && visible.requestKey !== requestKey;

  const { reportFailure } = entryContent;
  // A new item, revision or check interrupts the load and aborts its request.
  useScopedEffect(() => (checking ? undefined : Effect.tryPromise({
    try: (signal) => loadNodeDetail({ nodeKind: graphNode.kind, ownerId: graphNode.ownerId }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (node) => { setState({ requestKey, status: 'ready', node }); },
    onFailure: (error) => { setState({ requestKey, status: 'failed', report: reportFailure(error) }); },
  }))), [checking, graphNode.kind, graphNode.ownerId, loadNodeDetail, reportFailure, requestKey]);

  if (visible.status !== 'ready') {
    return (
      <>
        {relations}
        {visible.status === 'loading' ? (
          <p className={styles.muted} role="status">{explorerT('loading_details')}</p>
        ) : (
          <DetailFailure
            className={styles.muted}
            message={`${explorerT('details_temporarily_unavailable')}${locale === 'zh' ? '，' : '. '}${explorerT('select_it_again_and_retry')}`}
            report={visible.report}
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

  const sameNode = filter.nodeId === node.nodeId;
  const adjustedOnly = sameNode && filter.adjusted;
  const filterGroup = sameNode && filter.groupId !== null
    ? node.entryGroups.find(({ id }) => id === filter.groupId) ?? null
    : null;
  const groupMembers = filterGroup === null ? null : new Set(filterGroup.memberEntryIds);
  const adjustedCount = node.entries.filter(entryAdjusted).length;
  const listed = groupMembers !== null
    ? node.entries.filter(({ entryId }) => groupMembers.has(entryId))
    : adjustedOnly ? node.entries.filter(entryAdjusted) : node.entries;
  const pageCount = Math.max(1, Math.ceil(listed.length / entryPageSize));
  const openedIndex = sameNode && filter.entryId !== undefined
    ? listed.findIndex(({ entryId }) => entryId === filter.entryId) : -1;
  const page = Math.min(openedIndex >= 0 ? Math.floor(openedIndex / entryPageSize) : sameNode ? filter.page : 0, pageCount - 1);
  const shown = listed.slice(page * entryPageSize, (page + 1) * entryPageSize);
  const setPage = (next: number) => setFilter({ nodeId: node.nodeId, adjusted: adjustedOnly, groupId: filterGroup?.id ?? null, page: next });
  const diffEntryId = openDiff?.nodeId === node.nodeId ? openDiff.entryId : null;
  const patchedEntries = node.entries.filter(({ replacement }) => replacement !== null);
  const restorableTargets = node.kind === 'core'
    ? patchedEntries.flatMap(({ replacement }) => replacement?.canRestore ? [replacement.target] : [])
    : [];
  // Changing which patches apply rewrites each patched entry from its published original.
  const rewritten = node.kind === 'core'
    ? patchedEntries.filter(({ replacement }) => replacement?.change !== 'preserved').length
    : node.patches.filter(({ change }) => change !== 'preserved').length;

  return (
    <>
      <div className={styles.iacts}>
          <button
            aria-checked={checked}
            aria-label={explorerT('value_toggle', { value1: title })}
            className={styles.switch}
            disabled={!switchable || disabled}
            onClick={() => {
              const enable = runtime === 'disabled';
              void run(
                `node-switch:${node.nodeId}`,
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
        {node.canResetSwitchDefaults ? (
          <Button
            aria-label={explorerT('restore_value_default_toggle', { value1: title })}
            disabled={disabled}
            onClick={() => {
              void run(
                `reset-node:${node.nodeId}`,
                () => applySwitchAction({ kind: 'reset-node-switch-defaults', target: owner }),
                explorerT('default_toggle_restored'),
              );
            }}
            size="icon-sm"
            title={explorerT('restore_default_toggle')}
            type="button"
            variant="ghost"
          >
            <RotateCcw aria-hidden="true" />
          </Button>
        ) : null}
        {/* The package's own steps, worded as the design does: update, lock, then remove or keep. */}
        {node.kind === 'package' && graphNode.availableUpdateVersion !== null ? (
          <Button
            className={styles.goldAction}
            disabled={disabled || !node.canChangeMembership}
            onClick={() => {
              const version = graphNode.availableUpdateVersion!;
              void run(
                `update-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'pin', version }),
                explorerT('update_to_vvalue_prepared', { value1: version }),
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {explorerT('update_to_v')}{graphNode.availableUpdateVersion}
          </Button>
        ) : null}
        {node.kind === 'package' && node.membership.next && node.versions.next !== null && (node.hardPinned || node.canPinVersion) ? (
          <Button
            aria-label={node.hardPinned
              ? explorerT('unpin_vvalue', { value1: node.versions.next })
              : explorerT('pin_vvalue', { value1: node.versions.next })}
            disabled={disabled}
            onClick={() => {
              const version = node.versions.next!;
              void run(
                `pin-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, node.hardPinned ? { operation: 'add-unlocked' } : { operation: 'pin', version }),
                node.hardPinned ? explorerT('unlocked') : explorerT('vvalue_pinned', { value1: version }),
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {node.hardPinned ? explorerT('unlock') : t('inspector.lockVersion')}
          </Button>
        ) : null}
        {node.kind === 'package' && node.canChangeMembership ? (
          node.hardExcluded ? (
            <Button
              disabled={disabled}
              onClick={() => {
                void run(
                  `membership-node:${node.nodeId}`,
                  () => setPackageIntent(node.ownerId, { operation: 'clear' }),
                  explorerT('current_installation_retained'),
                );
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {explorerT('keep')}
            </Button>
          ) : (
            <Button
              aria-label={node.membership.installed ? explorerT('remove_value', { value1: title }) : explorerT('cancel_pending_installation')}
              disabled={disabled}
              onClick={() => {
                const installed = node.membership.installed;
                void run(
                  `membership-node:${node.nodeId}`,
                  () => setPackageIntent(node.ownerId, installed ? { operation: 'remove' } : { operation: 'clear' }),
                  installed ? explorerT('removal_of_this_extension_prepared') : explorerT('installation_cancelled'),
                );
              }}
              size="sm"
              type="button"
              variant="destructive"
            >
              {node.membership.installed ? t('inspector.remove') : explorerT('cancel_pending_installation')}
            </Button>
          )
        ) : null}
        {node.kind === 'core' && patchedEntries.length > 0 ? (
          <Button
            disabled={disabled || restorableTargets.length === 0}
            onClick={() => {
              void run(
                `restore-replacements:${node.nodeId}`,
                () => restoreReplacementTargets(restorableTargets),
                t('replacement.restorePlanned'),
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {t('replacement.restoreLocalEdits')}
          </Button>
        ) : null}
        {node.kind === 'package' && node.canRestoreAllOriginal ? (
          <Button
            disabled={disabled}
            onClick={() => {
              void run(
                `restore-node:${node.nodeId}`,
                () => installedVersion === null
                  ? Promise.resolve(false)
                  : applyPackageContentAction(node.ownerId, installedVersion, { kind: 'restore-package-original' }),
                explorerT('readable_modified_content_restored'),
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {explorerT('restore_all')}
          </Button>
        ) : null}
      </div>
      {feedback}
      {rewritten > 0 ? (
        <div className={styles.note} data-tone="gold">
          <p>{t(node.kind === 'core' ? 'replacement.rewriteWarning' : 'replacement.providerRewriteWarning', { count: rewritten })}</p>
        </div>
      ) : null}
      {node.notice ? (
        <div className={styles.note} data-tone="muted">
          <p>
            {[
              node.notice.unusedAutomaticPackage ? explorerT('node.notice.unusedAutomaticPackage', { name: title }) : null,
              node.notice.openingPresetCount > 0 ? explorerT('node.notice.openingPresets', { count: node.notice.openingPresetCount }) : null,
            ].filter(Boolean).join(explorerT('node.notice.separator'))}
          </p>
        </div>
      ) : null}
      {sheet ? (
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
      {node.entryGroups.length > 0 && (!sheet || sheetTab === 'entries') ? (
        <section aria-labelledby={`${filterId}-groups`} className={styles.section} data-variant={variant}>
          <div className={styles.section__head}>
            <h4 id={`${filterId}-groups`}>{t('entryGroup.heading', { count: node.entryGroups.length })}</h4>
          </div>
          <ul aria-labelledby={`${filterId}-groups`} className={styles.ents}>
            {node.entryGroups.map((group) => {
              const shownGroup = filterGroup?.id === group.id;
              const batch = (action: 'enable-all' | 'disable-all' | 'restore-defaults', success: string) => {
                void run(
                  `entry-group:${node.nodeId}:${group.id}:${action}`,
                  () => applySwitchAction({ kind: 'apply-entry-group', groupId: group.id, action }),
                  success,
                );
              };
              return (
                <li className={styles.ent} key={group.id}>
                  <span className={styles.ent__kind}>{t('entryGroup.kind')}</span>
                  <span className={styles.ent__main}>
                    <span className={styles.ent__name} title={group.description || group.id}>{group.displayName}</span>
                    <span className={styles.ent__sub} data-tone={group.unavailableEntryIds.length > 0 ? 'warn' : 'muted'}>
                      {[
                        t('entryGroup.enabled', { enabled: group.enabledCount, total: group.totalCount }),
                        group.unavailableEntryIds.length > 0 ? t('entryGroup.unavailable', { count: group.unavailableEntryIds.length }) : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <span className={styles.ent__acts}>
                      <button disabled={disabled || !group.canEnableAll} onClick={() => batch('enable-all', t('entryGroup.enabledAll'))} type="button">
                        {t('entryGroup.enableAll')}
                      </button>
                      <button disabled={disabled || !group.canDisableAll} onClick={() => batch('disable-all', t('entryGroup.disabledAll'))} type="button">
                        {t('entryGroup.disableAll')}
                      </button>
                      <button disabled={disabled || !group.canRestoreDefaults} onClick={() => batch('restore-defaults', t('entryGroup.defaultsRestored'))} type="button">
                        {t('entryGroup.restoreDefaults')}
                      </button>
                      <button
                        aria-pressed={shownGroup}
                        onClick={() => setFilter({ nodeId: node.nodeId, adjusted: false, groupId: shownGroup ? null : group.id, page: 0 })}
                        type="button"
                      >
                        {t(shownGroup ? 'entryGroup.showAllEntries' : 'entryGroup.showMembers')}
                      </button>
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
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
      <section aria-labelledby={filterId} className={styles.section} data-variant={variant} hidden={sheet && sheetTab !== 'entries'}>
        <div className={styles.section__head}>
          <h4 id={filterId}>{t('inspector.entries', { count: node.entries.length })}</h4>
          <span className={styles.spacer} />
          {node.entries.length > 0 ? (
            <div aria-label={t('inspector.entriesShown')} className={styles.seg} role="group">
              <button
                aria-pressed={!adjustedOnly && filterGroup === null}
                onClick={() => setFilter({ nodeId: node.nodeId, adjusted: false, groupId: null, page: 0 })}
                type="button"
              >
                {t('inspector.entriesAll')}
              </button>
              <button
                aria-pressed={adjustedOnly && filterGroup === null}
                onClick={() => setFilter({ nodeId: node.nodeId, adjusted: true, groupId: null, page: 0 })}
                type="button"
              >
                {t('inspector.entriesAdjusted', { count: adjustedCount })}
              </button>
              {filterGroup === null ? null : (
                <button aria-pressed="true" type="button">{filterGroup.displayName}</button>
              )}
            </div>
          ) : null}
        </div>
        {listed.length === 0 ? (
          <p className={styles.muted}>{explorerT('no_entries_to_adjust')}</p>
        ) : (
          <ul aria-labelledby={filterId} className={styles.ents}>
            {shown.map((entry) => {
              const name = entryTitle(entry);
              const adjusted = entryAdjusted(entry);
              const sub = entryLine(entry, adjusted, t, explorerT);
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
                    <span className={styles.ent__sub} data-tone={entry.notRunning ? 'warn' : adjusted ? 'gold' : 'muted'}>{sub}</span>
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
                    {entry.canResetSwitchDefault || restorable || restorableEdits || originalRestore || restoring || combined || entry.content.detailAvailable ? (
                      <span className={styles.ent__acts}>
                        {entry.canResetSwitchDefault ? (
                          <button
                            disabled={disabled}
                            onClick={() => {
                              void run(
                                `reset-entry:${node.nodeId}:${entry.entryId}`,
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
                            disabled={disabled}
                            onClick={() => {
                              void run(
                                `restore-entry:${node.nodeId}:${entry.entryId}`,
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
                            disabled={disabled}
                            onClick={() => {
                              void run(
                                `restore-replacement:${node.nodeId}:${entry.entryId}`,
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
                            disabled={disabled}
                            onClick={() => {
                              void run(
                                `restore-original:${node.nodeId}:${entry.entryId}`,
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
                  </span>
                  {entrySwitch(owner, entry.entryId, name, entry.enabled.next, disabled || !entry.editable)}
                  {bodyOpen ? (
                    <div className={styles.ent__diff}>
                      <ConfigurationReplacementChanges
                        key={`body:${visible.requestKey}`}
                        loadDetail={entryContent.loadReplacementBody}
                        reportFailure={reportFailure}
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
                        reportFailure={reportFailure}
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
                        reportFailure={reportFailure}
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
