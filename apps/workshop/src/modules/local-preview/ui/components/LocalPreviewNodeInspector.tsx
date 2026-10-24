'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Inbox, MousePointerClick, RotateCcw } from 'lucide-react';
import {
  addTransitionType,
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  ViewTransition,
  type RefObject,
} from 'react';

import type {
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionNodeV1,
  LocalPreviewInteractionPackageContentActionV1,
  LocalPreviewInteractionSwitchActionV1,
} from '@/modules/local-preview/view-model';
import { SectionHead } from '@/modules/shell/ui/SectionHead';

import {
  LocalPreviewEntryCard,
} from './LocalPreviewEntryCard';
import {
  LocalPreviewEntryContentDiff,
  type LocalPreviewEntryContentDetailRequestV1,
} from './LocalPreviewEntryContentDiff';
import {
  LOCAL_PREVIEW_ENTRY_PAGE_SIZE,
  LocalPreviewEntryPager,
} from './LocalPreviewEntryPager';
import {
  LocalPreviewPackageIntentActions,
  type LocalPreviewPackageIntent,
} from './LocalPreviewPackageIntentActions';
import { entryTitle } from './entry-presentation';
import { resolveLocalPreviewEntryPageSize } from './inspector-pagination';
import { localPreviewNodeLabelText } from './node-label-text';
import styles from './local-preview-inspector.module.css';

type MessageTranslator = (key: keyof typeof localPreviewExplorerMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewExplorerMessages, DEFAULT_LOCALE, key, params);

export interface LocalPreviewNodeInspectorProps {
  node: LocalPreviewInteractionNodeV1 | null;
  componentRole?: LocalPreviewGraphNodeViewModelV1['componentRole'];
  availableUpdateVersion?: string | null;
  checking?: boolean;
  applySwitchAction(
    action: LocalPreviewInteractionSwitchActionV1,
  ): Promise<boolean>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<boolean>;
  loadEntryContentDetail(
    request: LocalPreviewEntryContentDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionEntryContentDetailV1>;
  setPackageIntent(
    packageId: string,
    intent: LocalPreviewPackageIntent,
  ): Promise<boolean>;
}

function runtimeStatusLabel(
  status: LocalPreviewInteractionNodeV1['runtimeStatus']['next'], t: MessageTranslator = englishTranslation
): string {
  if (status === 'enabled') return t("all_enabled");
  if (status === 'mixed') return t("partly_enabled");
  if (status === 'disabled') return t("all_disabled");
  return t("unconfirmed");
}

function missingCurrentVersionLabel(
  node: LocalPreviewInteractionNodeV1,
  componentRole: LocalPreviewGraphNodeViewModelV1['componentRole'], t: MessageTranslator = englishTranslation
): string {
  if (node.kind === 'package') return t("not_installed_yet");
  return componentRole === 'role-pool' ? t("not_switched_yet") : t("not_activated_yet");
}

type EntryPageState = Readonly<{
  nodeId: string;
  page: number;
}>;

/** Bind the expanded diff selection to its node; changing nodes invalidates it. */
type DetailSelection = Readonly<{
  nodeId: string;
  entryId: string;
}>;

function nodeKindLabel(node: LocalPreviewInteractionNodeV1, t: MessageTranslator = englishTranslation): string {
  if (node.kind === 'component') return t("component");
  return node.packageType === 'dlc' ? 'DLC' : 'MOD';
}

/** Use useEffect during SSR and retain measurement before client painting. */
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Minimum breathing space below the filled column. */
const NODE_INSPECTOR_RESERVE_PX = 16;

/**
 * Increase capacity only in fixed-height columns with spare space, keeping natural card heights. Shrink with
 * hysteresis when a shorter viewport would clip content. Reset capacity when the entry count changes; skip
 * measurement without ResizeObserver. Only full pages can increase capacity, so last-page remainders cannot
 * create feedback oscillation. Freeze all measurement while an inline diff is open and measure immediately after
 * it closes.
 */
function useEntryPageSize(
  totalEntries: number,
  frozen: boolean,
): Readonly<{
  sectionRef: RefObject<HTMLElement | null>;
  entriesRef: RefObject<HTMLDivElement | null>;
  pageSize: number;
}> {
  const sectionRef = useRef<HTMLElement | null>(null);
  const entriesRef = useRef<HTMLDivElement | null>(null);
  const pageSizeRef = useRef(LOCAL_PREVIEW_ENTRY_PAGE_SIZE);
  const [pageSize, setPageSize] = useState(LOCAL_PREVIEW_ENTRY_PAGE_SIZE);
  const appliedPadRef = useRef(0);
  const frozenRef = useRef(frozen);
  const applyRef = useRef<() => void>(() => {});

  useIsomorphicLayoutEffect(() => {
    frozenRef.current = frozen;
  }, [frozen]);

  useIsomorphicLayoutEffect(() => {
    if (!frozen) applyRef.current();
  }, [frozen]);

  useIsomorphicLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const section = sectionRef.current;
    const column = section?.parentElement;
    if (!section || !column) return undefined;

    const reset = () => {
      pageSizeRef.current = LOCAL_PREVIEW_ENTRY_PAGE_SIZE;
      setPageSize(LOCAL_PREVIEW_ENTRY_PAGE_SIZE);
      section.style.removeProperty('--node-inspector-pad-bottom');
      appliedPadRef.current = 0;
    };

    const apply = () => {
      if (frozenRef.current) return;
      const columnHeight = column.clientHeight;
      if (columnHeight <= 0) return;
      // Adapt pagination only in fixed-height columns without scrolling.
      // Use baseline capacity and natural heights in document-flow or scrolling containers.
      if (getComputedStyle(column).overflowY !== 'hidden') {
        reset();
        return;
      }
      const natural = section.scrollHeight - appliedPadRef.current;
      const slack = columnHeight - natural - NODE_INSPECTOR_RESERVE_PX;
      const entries = entriesRef.current;
      const visible = entries?.children.length ?? 0;
      const avgSlot = visible > 0 ? (entries?.scrollHeight ?? 0) / visible : 0;
      let capacityDelta = 0;
      if (avgSlot > 0 && slack > 0) {
        capacityDelta = Math.floor(slack / avgSlot);
      } else if (avgSlot > 0 && slack < -NODE_INSPECTOR_RESERVE_PX) {
        // Shrink capacity when a shorter viewport would otherwise clip content permanently.
        capacityDelta = -Math.ceil(-slack / avgSlot);
      }
      const next = resolveLocalPreviewEntryPageSize({
        currentPageSize: pageSizeRef.current,
        visibleEntryCount: visible,
        totalEntryCount: totalEntries,
        capacityDelta,
      });
      if (next !== pageSizeRef.current) {
        pageSizeRef.current = next;
        setPageSize(next);
        return;
      }
      const pad = Math.max(0, slack);
      if (Math.abs(pad - appliedPadRef.current) < 1) return;
      appliedPadRef.current = pad;
      section.style.setProperty('--node-inspector-pad-bottom', `${pad}px`);
    };
    applyRef.current = apply;

    let measurementFrame: number | null = null;
    const scheduleApply = () => {
      if (frozenRef.current || measurementFrame !== null) return;
      measurementFrame = window.requestAnimationFrame(() => {
        measurementFrame = null;
        apply();
      });
    };

    // Reset to baseline capacity when entry count or node changes, then measure expansion.
    // Keep capacity frozen while the inline diff is open; remeasure after it closes.
    if (!frozenRef.current) reset();
    apply();
    const observer = new ResizeObserver(scheduleApply);
    observer.observe(section);
    observer.observe(column);
    return () => {
      if (measurementFrame !== null) {
        window.cancelAnimationFrame(measurementFrame);
      }
      observer.disconnect();
    };
  }, [totalEntries]);

  return { sectionRef, entriesRef, pageSize };
}

export function LocalPreviewNodeInspector({
  node,
  componentRole = node?.kind === 'component' ? 'ordinary' : null,
  availableUpdateVersion = null,
  checking = false,
  applySwitchAction,
  applyPackageContentAction,
  loadEntryContentDetail,
  setPackageIntent,
}: LocalPreviewNodeInspectorProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const [pendingOperation, setPendingOperation] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [detailSelection, setDetailSelection] = useState<DetailSelection | null>(null);
  const [entryPageState, setEntryPageState] = useState<EntryPageState>({
    nodeId: '',
    page: 0,
  });
  const inspectorNodeId = node?.nodeId ?? null;
  const activeDetailEntryId = detailSelection !== null
    && detailSelection.nodeId === inspectorNodeId
    ? detailSelection.entryId
    : null;
  const selectedDetailEntry = node !== null && activeDetailEntryId !== null
    ? node.entries.find(({ entryId }) => entryId === activeDetailEntryId) ?? null
    : null;

  const detailRequest = useMemo<LocalPreviewEntryContentDetailRequestV1 | null>(() => {
    if (
      node?.kind !== 'package'
      || node.versions.installed === null
      || selectedDetailEntry === null
    ) {
      return null;
    }
    return {
      packageId: node.ownerId,
      version: node.versions.installed,
      entryId: selectedDetailEntry.entryId,
    };
  }, [node, selectedDetailEntry]);
  // Consider the diff open only when its entry exists and a detail request is possible,
  // so refresh cannot leave frozen scrolling without a visible panel.
  const detailOpen = selectedDetailEntry !== null && detailRequest !== null;

  const { sectionRef, entriesRef, pageSize } = useEntryPageSize(
    node?.entries.length ?? 0,
    detailOpen,
  );
  const entryPageCount = Math.max(
    1,
    Math.ceil((node?.entries.length ?? 0) / pageSize),
  );
  const requestedEntryPage = node !== null && entryPageState.nodeId === node.nodeId
    ? entryPageState.page
    : 0;
  const entryPage = Math.min(requestedEntryPage, entryPageCount - 1);
  const visibleEntries = node === null
    ? []
    : node.entries.slice(
        entryPage * pageSize,
        (entryPage + 1) * pageSize,
      );

  async function runMutation(
    operationId: string,
    operation: () => Promise<boolean>,
    successMessage: string,
  ): Promise<void> {
    if (pendingOperation !== null || checking) return;
    setPendingOperation(operationId);
    setMessage(null);
    try {
      const applied = await operation();
      if (applied) setDetailSelection(null);
      // Superseded actions show no notice at all, so this line stays neutral:
      // it neither promises a retry nor points at a prompt that may be absent.
      setMessage(applied ? successMessage : t("the_adjustment_was_not_applied"));
    } catch {
      setMessage(t("the_adjustment_was_not_applied"));
    } finally {
      setPendingOperation(null);
    }
  }

  if (node === null) {
    return (
      <section className={`${styles.nodeInspector} ${styles.nodeInspector__empty}`}>
        <MousePointerClick aria-hidden="true" className={styles.nodeInspector__emptyIcon} />
        <h3>{t("select_content_in_the_graph_to_view_details")}</h3>
      </section>
    );
  }

  const toggleDetail = (entryId: string | null) => {
    startTransition(() => {
      addTransitionType('preview-entry');
      setDetailSelection((current) => entryId === null
        || (current?.nodeId === node.nodeId && current.entryId === entryId)
        ? null
        : { nodeId: node.nodeId, entryId });
    });
  };

  const title = localPreviewNodeLabelText(node.label, t);
  const mutationDisabled = checking || pendingOperation !== null;
  const installedVersion = node.versions.installed;
  const installedPackageVersion = node.kind === 'package'
    ? node.versions.installed
    : null;
  const componentMembershipActionAvailable = node.kind === 'component'
    && node.canChangeMembership;
  const nodeSwitchAvailable = !componentMembershipActionAvailable
    && node.editable
    && node.runtimeStatus.next !== null
    && node.runtimeStatus.next !== 'unknown';
  const nextRuntimeActive = node.runtimeStatus.next === 'enabled'
    || node.runtimeStatus.next === 'mixed';
  const statusMessage = pendingOperation !== null
    ? t("applying_adjustments")
    : checking
      ? t("updating_preview")
      : message;

  return (
    <section
      aria-labelledby={headingId}
      className={styles.nodeInspector}
      data-detail-open={detailOpen || undefined}
      data-empty-entries={node.entries.length === 0 || undefined}
      ref={sectionRef}
    >
      <SectionHead
        className={styles.nodeInspector__head}
        actions={
          <>
            {componentMembershipActionAvailable ? (
              <Button
                aria-label={`${node.membership.next ? t("deactivate") : t("activate")} ${title}`}
                disabled={mutationDisabled}
                onClick={() => {
                  const selected = !node.membership.next;
                  void runMutation(
                    `component-selection:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'set-owner-activation',
                      target: { kind: 'component', id: node.ownerId },
                      enabled: selected,
                    }),
                    selected ? t("component_activated") : t("component_deactivated"),
                  );
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {node.membership.next ? t("deactivate_component") : t("activate_component")}
              </Button>
            ) : nodeSwitchAvailable ? (
              <Button
                aria-checked={nextRuntimeActive}
                aria-label={t("value_toggle", { value1: title })}
                disabled={mutationDisabled}
                onClick={() => {
                  const checked = node.runtimeStatus.next === 'disabled';
                  void runMutation(
                    `node-switch:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'set-owner-activation',
                      target: { kind: node.kind, id: node.ownerId },
                      enabled: checked,
                    }),
                    checked ? t("enabled") : t("disabled"),
                  );
                }}
                role="switch"
                size="sm"
                type="button"
                variant="outline"
              >
                {runtimeStatusLabel(node.runtimeStatus.next, t)}
              </Button>
            ) : (
              <Badge variant="outline">
                {runtimeStatusLabel(node.runtimeStatus.next, t)}
              </Badge>
            )}
            {node.canResetSwitchDefaults ? (
              <Button
                aria-label={t("restore_value_default_toggle", { value1: title })}
                disabled={mutationDisabled}
                onClick={() => {
                  void runMutation(
                    `reset-node:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'reset-node-switch-defaults',
                      target: { kind: node.kind, id: node.ownerId },
                    }),
                    t("default_toggle_restored"),
                  );
                }}
                size="icon-sm"
                title={t("restore_default_toggle")}
                type="button"
                variant="ghost"
              >
                <RotateCcw />
              </Button>
            ) : null}
            {node.kind === 'package' ? (
              <>
                <LocalPreviewPackageIntentActions
                  availableUpdateVersion={availableUpdateVersion}
                  disabled={mutationDisabled}
                  node={node}
                  runMutation={runMutation}
                  setPackageIntent={setPackageIntent}
                />
                {node.canRestoreAllOriginal ? (
                  <Button
                    disabled={mutationDisabled}
                    onClick={() => {
                      void runMutation(
                        `restore-node:${node.nodeId}`,
                        () => installedPackageVersion === null
                          ? Promise.resolve(false)
                          : applyPackageContentAction(
                              node.ownerId,
                              installedPackageVersion,
                              { kind: 'restore-package-original' },
                            ),
                        t("all_content_restored"),
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t("restore_all")}</Button>
                ) : null}
              </>
            ) : null}
          </>
        }
        headingId={headingId}
        meta={
          <div className={styles.nodeInspector__messageSlot} aria-live="polite">
            {statusMessage ? (
              <p className={styles.nodeInspector__message} role="status">
                {statusMessage}
              </p>
            ) : null}
          </div>
        }
        title={title}
        titleExtras={
          <>
            <Badge variant={node.kind === 'component' ? 'secondary' : 'outline'}>
              {nodeKindLabel(node, t)}
            </Badge>
            {installedVersion === null ? (
              <span className={styles.nodeInspector__notCurrent}>
                {missingCurrentVersionLabel(node, componentRole, t)}
              </span>
            ) : (
              <Badge className="c-mono" variant="outline">
                v{installedVersion}
              </Badge>
            )}
          </>
        }
      />

      {node.notice ? (
        <p className={styles.nodeInspector__notice}>
          {[
            node.notice.unusedAutomaticPackage
              ? t("node.notice.unusedAutomaticPackage", { name: title })
              : null,
            node.notice.openingPresetCount > 0
              ? t("node.notice.openingPresets", { count: node.notice.openingPresetCount })
              : null,
          ].filter(Boolean).join(t("node.notice.separator"))}
        </p>
      ) : null}

      {node.entries.length === 0 ? (
        <p className={styles.nodeInspector__noEntries}>
          <Inbox aria-hidden="true" />
          {t("no_entries_to_adjust")}
        </p>
      ) : null}

      <div className={styles.nodeInspector__entries} ref={entriesRef}>
        {visibleEntries.map((entry) => {
          const detailOpenForEntry = activeDetailEntryId === entry.entryId
            && detailRequest !== null;
          return (
            <LocalPreviewEntryCard
              detailOpen={detailOpenForEntry}
              detailPanel={detailOpenForEntry && detailRequest ? (
                <LocalPreviewEntryContentDiff
                  loadDetail={loadEntryContentDetail}
                  onClose={() => toggleDetail(null)}
                  request={detailRequest}
                  title={entryTitle(entry)}
                />
              ) : null}
              entry={entry}
              key={entry.entryId}
              mutationDisabled={mutationDisabled}
              onRestoreOriginal={() => {
                void runMutation(
                  `restore-entry:${node.nodeId}:${entry.entryId}`,
                  () => installedPackageVersion === null
                    ? Promise.resolve(false)
                    : applyPackageContentAction(
                        node.ownerId,
                        installedPackageVersion,
                        {
                          kind: 'restore-entry-original',
                          entryId: entry.entryId,
                        },
                      ),
                  t("content_restored"),
                );
              }}
              onResetSwitchDefault={() => {
                void runMutation(
                  `reset-entry:${node.nodeId}:${entry.entryId}`,
                  () => applySwitchAction({
                    kind: 'reset-entry-switch-default',
                    owner: { kind: node.kind, id: node.ownerId },
                    entryId: entry.entryId,
                  }),
                  t("default_toggle_restored"),
                );
              }}
              onSwitchToggle={(checked) => {
                void runMutation(
                  `entry-switch:${node.nodeId}:${entry.entryId}`,
                  () => applySwitchAction({
                    kind: 'set-entry-enabled',
                    owner: { kind: node.kind, id: node.ownerId },
                    entryId: entry.entryId,
                    enabled: checked,
                  }),
                  checked ? t("entry_enabled") : t("entry_disabled"),
                );
              }}
              onToggleDetail={() => toggleDetail(entry.entryId)}
              ownerKind={node.kind}
            />
          );
        })}
      </div>

      <ViewTransition
        default="none"
        update={{ 'preview-entry': styles.entryTransition, default: 'none' }}
      >
        <LocalPreviewEntryPager
          label={t("value_entry_pages", { value1: title })}
          onPageChange={(nextPage) => {
            setEntryPageState({ nodeId: node.nodeId, page: nextPage });
            setDetailSelection(null);
          }}
          page={entryPage}
          pageSize={pageSize}
          totalEntries={node.entries.length}
        />
      </ViewTransition>
    </section>
  );
}
