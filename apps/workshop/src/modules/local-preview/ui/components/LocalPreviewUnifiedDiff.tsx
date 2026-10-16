'use client';

import type { MessageParameters } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewWorkspaceMessages } from '@/modules/local-preview/ui/components/workspace-messages';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { useId, useState } from 'react';

import type {
  LocalPreviewUnifiedDiffGroupIdV1,
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedEntryDiffGroupV1,
  LocalPreviewUnifiedEntryDiffItemV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import {
  LOCAL_PREVIEW_ENTRY_PAGE_SIZE,
  LocalPreviewEntryPager,
} from './LocalPreviewEntryPager';
import { entryKindLabel } from './local-preview-entry';
import { localPreviewNodeLabelText } from './node-label-text';
import styles from './local-preview-visuals.module.css';

type MessageTranslator = (key: keyof typeof localPreviewWorkspaceMessages.en, params?: MessageParameters) => string;

export interface LocalPreviewUnifiedDiffProps {
  diff: LocalPreviewUnifiedDiffViewModelV1;
  className?: string;
}

function enabledLabel(value: boolean | null, t: MessageTranslator): string {
  if (value === true) return t("enable");
  if (value === false) return t("deactivate");
  return t("unconfirmed");
}

function versionTransition(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  if (item.beforeVersion === null && item.afterVersion === null) return t("version_unconfirmed");
  if (item.componentReplacement) return t("diff.currentOption", { version: item.afterVersion ?? '' });
  if (item.beforeVersion === null) {
    return `${item.kind === 'component' ? t("inactive") : t("not_installed")} → v${item.afterVersion}`;
  }
  if (item.afterVersion === null) {
    return `v${item.beforeVersion} → ${item.kind === 'component' ? t("deactivate") : t("remove")}`;
  }
  return `v${item.beforeVersion} → v${item.afterVersion}`;
}

function runtimeStatusLabel(
  value: LocalPreviewUnifiedNodeDiffItemV1['afterRuntimeStatus'],
  kind: LocalPreviewUnifiedNodeDiffItemV1['kind'], t: MessageTranslator
): string {
  if (value === 'enabled') return t("enabled_109");
  if (value === 'mixed') return t("partly_enabled");
  if (value === 'disabled') return t("all_disabled");
  if (value === 'unknown') return t("unconfirmed");
  return kind === 'component' ? t("inactive") : t("not_installed");
}

function runtimeTransition(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  return `${runtimeStatusLabel(item.beforeRuntimeStatus, item.kind, t)} → ${runtimeStatusLabel(item.afterRuntimeStatus, item.kind, t)}`;
}

function nodeStatusText(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  const { status } = item;
  switch (status.kind) {
    case 'switch':
      return t("diff.status.switch", {
        from: localPreviewNodeLabelText(status.from, t),
      });
    case 'added': {
      const action = t(item.kind === 'component'
        ? "diff.status.activationPrepared"
        : "diff.status.installationPrepared");
      return item.afterVersion
        ? t("diff.status.addedVersion", { action, version: item.afterVersion })
        : action;
    }
    case 'removed':
      if (item.kind === 'component') return t("diff.status.componentRemoved");
      return item.beforeVersion
        ? t("diff.status.uninstallVersion", { version: item.beforeVersion })
        : t("diff.status.uninstall");
    case 'version-changed':
      return t("diff.status.versionChanged", {
        before: item.beforeVersion ?? t("diff.unknown"),
        after: item.afterVersion ?? t("diff.unknown"),
      });
    case 'runtime-changed':
      return t("diff.status.runtimeChanged", {
        before: runtimeStatusLabel(item.beforeRuntimeStatus, item.kind, t),
        after: runtimeStatusLabel(item.afterRuntimeStatus, item.kind, t),
      });
    case 'ownership-changed':
      return t(item.afterInstallationOwnership === 'manual'
        ? "diff.status.manual"
        : "diff.status.automatic");
    case 'entries-adjusted':
      return t("diff.status.entriesAdjusted");
  }
}

function entryTransition(item: LocalPreviewUnifiedEntryDiffItemV1, t: MessageTranslator): string {
  if (item.change === 'added') return t("diff.entryAdded", { after: enabledLabel(item.afterEnabled, t) });
  if (item.change === 'removed') return t("diff.entryRemoved", { before: enabledLabel(item.beforeEnabled, t) });
  if (item.componentReplacement) return t("current_component_content_selected_component_content");
  const enabled = item.beforeEnabled === item.afterEnabled
    ? null
    : `${enabledLabel(item.beforeEnabled, t)} → ${enabledLabel(item.afterEnabled, t)}`;
  const content = item.contentChangedFromInstalled
    ? t("local_content_original_content")
    : null;
  return [enabled, content].filter(Boolean).join(t("diff.entryTransition.separator"));
}

function groupBadgeVariant(
  groupId: LocalPreviewUnifiedDiffGroupIdV1,
): 'secondary' | 'outline' | 'destructive' {
  if (groupId === 'removed') return 'destructive';
  return groupId === 'added' ? 'secondary' : 'outline';
}

/** Diff page state belongs to its view model; new content starts at the first page. */
type EntryPageState = Readonly<{
  resetToken: LocalPreviewUnifiedDiffViewModelV1;
  page: number;
}>;

type VisibleEntryGroup = Readonly<{
  group: LocalPreviewUnifiedEntryDiffGroupV1;
  items: readonly LocalPreviewUnifiedEntryDiffItemV1[];
}>;

/**
 * Slice entry rows at baseline capacity with continuous numbering across groups. Retain every group label even
 * when that group has no entries on the current page.
 */
function visibleEntryGroups(
  entryGroups: readonly LocalPreviewUnifiedEntryDiffGroupV1[],
  page: number,
): readonly VisibleEntryGroup[] {
  const pageStart = page * LOCAL_PREVIEW_ENTRY_PAGE_SIZE;
  const pageEnd = pageStart + LOCAL_PREVIEW_ENTRY_PAGE_SIZE;
  let offset = 0;
  return entryGroups.map((group) => {
    const items = group.items.slice(
      Math.max(0, pageStart - offset),
      Math.max(0, pageEnd - offset),
    );
    offset += group.items.length;
    return { group, items };
  });
}

/**
 * Render node identity, version/runtime facts, and explicit intent normally. Page entry rows at baseline
 * capacity, with page state owned by this node.
 */
function LocalPreviewUnifiedDiffItem({
  item,
  resetToken,
}: Readonly<{
  item: LocalPreviewUnifiedNodeDiffItemV1;
  resetToken: LocalPreviewUnifiedDiffViewModelV1;
}>) {
  const t = useTranslations(localPreviewWorkspaceMessages);
  const title = localPreviewNodeLabelText(item.label, t);
  const [entryPageState, setEntryPageState] = useState<EntryPageState | null>(null);
  const totalEntries = item.entryGroups.reduce(
    (count, group) => count + group.items.length,
    0,
  );
  const pageCount = Math.max(
    1,
    Math.ceil(totalEntries / LOCAL_PREVIEW_ENTRY_PAGE_SIZE),
  );
  const requestedPage = entryPageState !== null
    && entryPageState.resetToken === resetToken
    ? entryPageState.page
    : 0;
  const page = Math.min(requestedPage, pageCount - 1);

  return (
    <article className={styles.unifiedDiffItem}>
      <div className={styles.unifiedDiffItem__head}>
        <div className={styles.unifiedDiffItem__identity}>
          <Badge variant={item.kind === 'component' ? 'secondary' : 'outline'}>
            {item.kind === 'component' ? t("component") : t("extension")}
          </Badge>
          <h4>{title}</h4>
        </div>
        <span className={styles.unifiedDiffItem__status}>{nodeStatusText(item, t)}</span>
      </div>
      <dl className={styles.unifiedDiffItem__facts}>
        <div>
          <dt>{t("version")}</dt>
          <dd>{versionTransition(item, t)}</dd>
        </div>
        <div>
          <dt>{t("runtime_status")}</dt>
          <dd>{runtimeTransition(item, t)}</dd>
        </div>
      </dl>
      {item.hardPinned || item.hardExcluded ? (
        <ul className={styles.unifiedDiffItem__intent} aria-label={t("explicit_intent")}>
          {item.hardPinned ? <li>{t("version_locked")}</li> : null}
          {item.hardExcluded ? <li>{t("explicitly_removed")}</li> : null}
        </ul>
      ) : null}
      {item.entryGroups.length > 0 ? (
        <div className={styles.unifiedDiffEntries}>
          {visibleEntryGroups(item.entryGroups, page).map(({ group, items }) => (
            <section key={group.groupId}>
              <h5>
                {t(group.groupId === 'removed' && item.kind === 'component'
                  ? "diff.entryGroup.removed-component"
                  : `diff.entryGroup.${group.groupId}`)}
              </h5>
              {items.length > 0 ? (
                <ul>
                  {items.map((entry) => (
                    <li key={`${entry.kind}:${entry.entryId}`}>
                      <code>{entry.entryId}</code>
                      <span>{entryKindLabel(entry.kind, t)}</span>
                      <strong>{entryTransition(entry, t)}</strong>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      ) : null}
      <LocalPreviewEntryPager
        label={t("value_entry_pages", { value1: title })}
        onPageChange={(nextPage) => setEntryPageState({ resetToken, page: nextPage })}
        page={page}
        pageSize={LOCAL_PREVIEW_ENTRY_PAGE_SIZE}
        totalEntries={totalEntries}
      />
    </article>
  );
}

export function LocalPreviewUnifiedDiff({
  diff,
  className,
}: LocalPreviewUnifiedDiffProps) {
  const t = useTranslations(localPreviewWorkspaceMessages);
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(styles.unifiedDiff, className)}
    >
      <WorkshopSectionHead
        actions={diff.summary.hasChanges ? (
          <>
            <Badge variant="outline">{diff.summary.changedNodes} {t("adjustments")}</Badge>
            <Badge variant="outline">{diff.summary.changedEntries} {t("entries")}</Badge>
          </>
        ) : undefined}
        actionsLabel={t("difference_summary")}
        headingId={headingId}
        title={t("adjustments_123")}
      />

      {!diff.summary.hasChanges ? (
        <div className={styles.unifiedDiff__empty}>
          <h3>{t("no_adjustments_yet")}</h3>
          <p>{t("version_and_toggle_changes_appear_here_after_you_adjust_them")}</p>
        </div>
      ) : (
        <div className={styles.unifiedDiff__groups}>
          {diff.groups.map((group) => (
            <section
              aria-labelledby={`${headingId}-${group.groupId}`}
              className={styles.unifiedDiffGroup}
              data-group={group.groupId}
              key={group.groupId}
            >
              <div className={styles.unifiedDiffGroup__head}>
                <h3 id={`${headingId}-${group.groupId}`}>{t(`diff.group.${group.groupId}`)}</h3>
                <Badge variant={groupBadgeVariant(group.groupId)}>{group.items.length}</Badge>
              </div>
              <div className={styles.unifiedDiffGroup__items}>
                {group.items.map((item) => (
                  <LocalPreviewUnifiedDiffItem
                    item={item}
                    key={item.nodeId}
                    resetToken={diff}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
