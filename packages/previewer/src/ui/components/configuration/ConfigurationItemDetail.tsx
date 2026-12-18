'use client';
import { DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import { Button } from '@daoyuan/ui/button';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useId, useState, type ReactNode } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  localPreviewInteractionNodeSchemaV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewInteractionEntryV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewInteractionPackageContentActionV1,
  type LocalPreviewInteractionSwitchActionV1,
} from '@daoyuan/previewer/view-model';

import { LocalPreviewEntryContentDiff, type LocalPreviewEntryContentDiffProps } from '../LocalPreviewEntryContentDiff';
import { enabledLabel, entryFacts, entryKindLabel, entryTitle } from '../entry-presentation';
import { localPreviewNodeLabelText } from '../node-label-text';
import styles from './configuration.module.css';

/** Entries per page in the inspector's compact list. */
const ENTRY_PAGE_SIZE = 6;

type DetailState =
  | Readonly<{ requestKey: string; status: 'loading' }>
  | Readonly<{ requestKey: string; status: 'ready'; node: LocalPreviewInteractionNodeV1 }>
  | Readonly<{ requestKey: string; status: 'failed' }>;

/** A package adjustment an item's actions set: add it, pin a version, remove it, or clear the adjustment. */
type ConfigurationPackageIntent =
  | Readonly<{ operation: 'add-unlocked' }>
  | Readonly<{ operation: 'pin'; version: string }>
  | Readonly<{ operation: 'remove' | 'clear' }>;

/** A built-in or package entry that in-place replacements patch, by its owner and stable entry ID. */
type ConfigurationReplacementTarget = Readonly<{ packageId: string; entryId: string }>;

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
   * Plans restoring the expected content of patched entries whose captured content differs, as an undoable
   * adjustment that the next save writes. Their switches and the installation stay as they are.
   */
  restoreReplacementTargets(targets: readonly ConfigurationReplacementTarget[]): Promise<boolean>;
  loadNodeDetail(
    request: Readonly<{ nodeKind: LocalPreviewInteractionNodeV1['kind']; ownerId: string }>,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionNodeV1>;
  loadEntryContentDetail: LocalPreviewEntryContentDiffProps['loadDetail'];
  setPackageIntent(packageId: string, intent: ConfigurationPackageIntent): Promise<boolean>;
}

type ConfigurationItemDetailProps = ConfigurationDetailActions & Readonly<{
  node: LocalPreviewGraphNodeViewModelV1;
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
type EntryFilter = Readonly<{ nodeId: string; adjusted: boolean; groupId: string | null; page: number }>;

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

type ConfigurationT = ReturnType<typeof useTranslations<keyof typeof configurationWorkbenchMessages.en>>;
type EntryReplacement = NonNullable<LocalPreviewInteractionEntryV1['replacement']>;

function replacementTone(replacement: EntryReplacement): 'warn' | 'gold' | 'muted' {
  if (replacement.status !== 'merged' && replacement.status !== 'original') return 'warn';
  return replacement.observation === 'differs' || replacement.observation === 'owner-changed' || replacement.change !== 'preserved'
    ? 'gold'
    : 'muted';
}

type ExplorerT = ReturnType<typeof useTranslations<keyof typeof localPreviewExplorerMessages.en>>;

/**
 * A patched entry's in-place replacement in words: who patches it, in merge order, which fields their merged result
 * changes or contests, whether that changes on save, and how the read content compares with what they expect.
 */
function replacementLine(replacement: EntryReplacement, current: string | null, t: ConfigurationT, explorerT: ExplorerT): string {
  const providers = replacement.providers
    .map(({ label, version }) => `${localPreviewNodeLabelText(label, explorerT)} v${version}`)
    .join(t('replacement.listSeparator'));
  const more = replacement.providerCount - replacement.providers.length;
  const parts = [
    replacement.status === 'original'
      ? t('replacement.status.original')
      : more > 0
        ? t('replacement.patchedByMore', { names: providers, count: more })
        : t('replacement.patchedByNames', { names: providers }),
    replacement.pointers.length === 0 ? null : t(
      replacement.conflicting ? 'replacement.conflictFields' : 'replacement.fields',
      { pointers: replacement.pointers.map((pointer) => pointer || '/').join(t('replacement.listSeparator')) },
    ),
    replacement.rebasedFrom?.length && current ? t('replacement.rebased', {
      versions: replacement.rebasedFrom.join(t('replacement.listSeparator')), current,
    }) : null,
    replacement.conflictLine ? t('replacement.line', { line: replacement.conflictLine }) : null,
    replacement.baseVersion && replacement.failure === 'text-alignment-limit'
      ? t('replacement.alignmentLimit', { version: replacement.baseVersion })
      : replacement.baseVersion && replacement.failure === 'text-base-mismatch'
        ? t('replacement.base', { version: replacement.baseVersion })
        : replacement.baseVersion && replacement.conflicting && current
          ? t('replacement.upstream', { version: replacement.baseVersion, current })
          : replacement.status === 'merged' || replacement.status === 'original' ? null : t(`replacement.status.${replacement.status}`),
    replacement.change === 'added' || replacement.change === 'changed' ? t(`replacement.change.${replacement.change}`) : null,
    replacement.restorePending
      ? t('replacement.restorePending')
      : replacement.observation === null || replacement.observation === 'expected'
        ? null
        : t(`replacement.observation.${replacement.observation}`),
  ];
  return parts.filter(Boolean).join(' · ');
}

/**
 * The selected item's actions and entries in the configuration inspector: the runtime switch and the package's own
 * actions in one row, then its entries as a compact list with their switches. It loads the item's detail as the
 * shipped inspector does, and runs the same adjustments.
 */
export function ConfigurationItemDetail({
  node: graphNode,
  relations,
  revision,
  checking = false,
  loadNodeDetail,
  loadEntryContentDetail,
  applySwitchAction,
  applyPackageContentAction,
  setPackageIntent,
  restoreReplacementTargets,
  variant = 'inspector',
}: ConfigurationItemDetailProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const sheet = variant === 'sheet';
  const [sheetTab, setSheetTab] = useState<'relations' | 'entries'>('relations');
  const entryPageSize = sheet ? 7 : ENTRY_PAGE_SIZE;
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const requestKey = `${revision}\u0000${graphNode.nodeId}`;
  const [state, setState] = useState<DetailState>({ requestKey, status: 'loading' });
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<EntryFilter>({ nodeId: '', adjusted: false, groupId: null, page: 0 });
  const [openDiff, setOpenDiff] = useState<{ nodeId: string; entryId: string; combined: boolean } | null>(null);
  const filterId = useId();

  // A new revision keeps the loaded detail of the same item on screen while it reloads.
  const visible: DetailState = state.requestKey === requestKey
    ? state
    : state.status === 'ready' && state.node.nodeId === graphNode.nodeId
      ? state
      : { requestKey, status: 'loading' };
  const refreshing = visible.status === 'ready' && visible.requestKey !== requestKey;

  // A new item, revision or check interrupts the load and aborts its request.
  useScopedEffect(() => (checking ? undefined : Effect.tryPromise({
    try: (signal) => loadNodeDetail({ nodeKind: graphNode.kind, ownerId: graphNode.ownerId }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (loaded) => {
      const parsed = localPreviewInteractionNodeSchemaV1.safeParse(loaded);
      setState(parsed.success ? { requestKey, status: 'ready', node: parsed.data } : { requestKey, status: 'failed' });
    },
    // The item shows its unavailable state, as before.
    onFailure: () => { setState({ requestKey, status: 'failed' }); },
  }))), [checking, graphNode.kind, graphNode.ownerId, loadNodeDetail, requestKey]);

  if (visible.status !== 'ready') {
    return (
      <>
        {relations}
        {visible.status === 'loading' ? (
          <p className={styles.muted} role="status">{explorerT('loading_details')}</p>
        ) : (
          <p className={styles.muted} role="alert">
            {explorerT('details_temporarily_unavailable')} {explorerT('select_it_again_and_retry')}
          </p>
        )}
      </>
    );
  }

  const { node } = visible;
  const title = localPreviewNodeLabelText(node.label, explorerT);
  const disabled = checking || refreshing || pending !== null;
  const installedVersion = node.kind === 'package' ? node.versions.installed : null;
  function run(operationId: string, operation: () => Promise<boolean>, success: string): Promise<void> {
    if (pending !== null || checking) return Promise.resolve();
    setPending(operationId);
    setMessage(null);
    return runPromise(portStep(operation).pipe(
      Effect.match({
        onSuccess: (applied) => {
          if (applied) setOpenDiff(null);
          setMessage(applied ? success : explorerT('the_adjustment_was_not_applied'));
        },
        onFailure: () => {
          setMessage(explorerT('the_adjustment_was_not_applied'));
        },
      }),
      Effect.ensuring(Effect.sync(() => setPending(null))),
    ));
  }

  const owner = entryOwner(node);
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
  const page = Math.min(sameNode ? filter.page : 0, pageCount - 1);
  const shown = listed.slice(page * entryPageSize, (page + 1) * entryPageSize);
  const setPage = (next: number) => setFilter({ nodeId: node.nodeId, adjusted: adjustedOnly, groupId: filterGroup?.id ?? null, page: next });
  const diffEntryId = openDiff?.nodeId === node.nodeId ? openDiff.entryId : null;
  const patchedEntries = node.entries.filter(({ replacement }) => replacement !== null);
  const restorableTargets = node.kind === 'core'
    ? patchedEntries
      .filter(({ replacement }) => replacement?.canRestore === true)
      .map(({ entryId }) => ({ packageId: node.ownerId, entryId }))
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
      <p aria-live="polite" className={styles.iacts__message}>
        {pending !== null ? explorerT('applying_adjustments') : checking ? explorerT('updating_preview') : message}
      </p>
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
        <div aria-label={title} className={styles.sheetTabs} role="tablist">
          {(['relations', 'entries'] as const).map((candidate) => (
            <button
              aria-selected={sheetTab === candidate}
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
              const switchAvailable = entry.editable && entry.enabled.next !== null;
              const sub = entryLine(entry, adjusted, t, explorerT);
              const restorable = node.kind === 'package' && entry.content.canRestoreOriginal;
              const restorableEdits = entry.replacement?.canRestore === true;
              const combined = entry.replacement?.status === 'merged' && (entry.kind === 'worldbook' || entry.kind === 'character');
              const bodyOpen = combined && diffEntryId === entry.entryId && openDiff?.combined;
              const diffOpen = !openDiff?.combined && diffEntryId === entry.entryId && installedVersion !== null;
              return (
                <li className={styles.ent} key={entry.entryId}>
                  <span className={styles.ent__kind}>{entryKindLabel(entry.kind, explorerT)}</span>
                  <span className={styles.ent__main}>
                    <span className={styles.ent__name} title={entry.entryId}>{name}</span>
                    <span className={styles.ent__sub} data-tone={entry.notRunning ? 'warn' : adjusted ? 'gold' : 'muted'}>{sub}</span>
                    {entry.replacement === null ? null : (
                      <span className={styles.ent__sub} data-tone={replacementTone(entry.replacement)}>
                        {replacementLine(entry.replacement, node.versions.next, t, explorerT)}
                      </span>
                    )}
                    {entry.canResetSwitchDefault || restorable || restorableEdits || combined || entry.content.detailAvailable ? (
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
                                () => restoreReplacementTargets([{ packageId: node.ownerId, entryId: entry.entryId }]),
                                t('replacement.restorePlanned'),
                              );
                            }}
                            type="button"
                          >
                            {t('replacement.restoreLocalEdits')}
                          </button>
                        ) : null}
                        {combined ? (
                          <button
                            aria-expanded={bodyOpen}
                            onClick={() => setOpenDiff(bodyOpen ? null : { nodeId: node.nodeId, entryId: entry.entryId, combined: true })}
                            type="button"
                          >
                            {explorerT('combined_body')}
                          </button>
                        ) : null}
                        {entry.content.detailAvailable && installedVersion !== null ? (
                          <button
                            aria-expanded={diffOpen}
                            onClick={() => setOpenDiff(diffOpen ? null : { nodeId: node.nodeId, entryId: entry.entryId, combined: false })}
                            type="button"
                          >
                            {explorerT('view_content_changes')}
                          </button>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <button
                    aria-checked={entry.enabled.next === true}
                    aria-label={explorerT('value_toggle', { value1: name })}
                    className={styles.miniSwitch}
                    disabled={!switchAvailable || disabled}
                    onClick={() => {
                      const enable = entry.enabled.next !== true;
                      void run(
                        `entry-switch:${node.nodeId}:${entry.entryId}`,
                        () => applySwitchAction({ kind: 'set-entry-enabled', owner, entryId: entry.entryId, enabled: enable }),
                        enable ? explorerT('entry_enabled') : explorerT('entry_disabled'),
                      );
                    }}
                    role="switch"
                    type="button"
                  />
                  {bodyOpen || (diffOpen && installedVersion !== null) ? (
                    <div className={styles.ent__diff}>
                      <LocalPreviewEntryContentDiff
                        loadDetail={loadEntryContentDetail}
                        onClose={() => setOpenDiff(null)}
                        key={visible.requestKey}
                        request={bodyOpen
                          ? { target: { packageId: node.ownerId, entryId: entry.entryId } }
                          : { packageId: node.ownerId, version: installedVersion!, entryId: entry.entryId }}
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
