'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import type {
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedEntryDiffItemV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@daoyuan/previewer/view-model';

import { nodeStatusText, versionTransition } from '../diff-text';
import { localPreviewNodeLabelText } from '../node-label-text';
import styles from './configuration.module.css';

/** Entry rows a card lists before it counts the rest. */
const ENTRY_ROWS = 3;

/** An entry's name from its ID: the part after `.<kind>.`, as the inspector titles entries without a label. */
function entryName(entry: LocalPreviewUnifiedEntryDiffItemV1): string {
  const separator = `.${entry.kind}.`;
  const index = entry.entryId.indexOf(separator);
  const name = index < 0 ? '' : entry.entryId.slice(index + separator.length);
  return name.length > 0 ? name : entry.entryId;
}

function DiffCard({ item, compact }: Readonly<{ item: LocalPreviewUnifiedNodeDiffItemV1; compact: boolean }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const diffT = useTranslations(localPreviewWorkspaceMessages);
  const enabled = (value: boolean | null) => (value === true ? diffT('enabled_109') : value === false ? diffT('disabled_158') : diffT('unconfirmed'));
  const runtime = (value: LocalPreviewUnifiedNodeDiffItemV1['afterRuntimeStatus']) => (
    value === 'enabled' ? diffT('all_enabled')
      : value === 'mixed' ? diffT('partly_enabled')
        : value === 'disabled' ? diffT('all_disabled')
          : value === 'unknown' ? diffT('unconfirmed') : diffT('not_installed')
  );
  // An entry's move as the board words it: "Absent → Enabled", "Enabled → Remove", "Local → Original".
  const transition = (entry: LocalPreviewUnifiedEntryDiffItemV1) => {
    if (entry.change === 'added') return `${t('adjustments.absent')} → ${enabled(entry.afterEnabled)}`;
    if (entry.change === 'removed') return `${enabled(entry.beforeEnabled)} → ${t('adjustments.remove')}`;
    if (entry.beforeEnabled !== entry.afterEnabled) return `${enabled(entry.beforeEnabled)} → ${enabled(entry.afterEnabled)}`;
    if (entry.contentChangedFromInstalled) return t('adjustments.localToOriginal');
    // In-place replacements change what the entry holds while it stays where it is.
    return entry.change === 'content-changed' ? diffT('diff.entry.replacedInPlace') : '';
  };
  const entries = item.entryGroups.flatMap(({ items }) => items);
  // What changes, then why: the version or runtime move, then the intent behind it.
  const change = item.groupId === 'settings-changed'
    ? t('adjustments.runtime', { change: `${runtime(item.beforeRuntimeStatus)} → ${runtime(item.afterRuntimeStatus)}` })
    : item.groupId === 'removed' ? nodeStatusText(item, diffT) : versionTransition(item, diffT);
  // A phone card is one line under the name: the move, a lock, and how many entries it touches.
  const code = (compact ? [
    item.groupId === 'settings-changed' ? `${runtime(item.beforeRuntimeStatus)} → ${runtime(item.afterRuntimeStatus)}` : change,
    item.hardPinned ? t('adjustments.versionLocked') : null,
    entries.length > 0 ? t('adjustments.entries', { count: entries.length }) : null,
  ] : [
    change,
    item.hardPinned ? t('adjustments.versionLocked') : null,
    item.hardExcluded ? t('adjustments.explicitlyRemoved') : null,
    item.groupId === 'added' && item.provenance === 'user' && !item.hardPinned ? t('adjustments.yourSelection') : null,
  ]).filter(Boolean).join(' · ');
  // Entries an item adds or removes whole read as one line; settings list each entry.
  const whole = item.groupId === 'added' || item.groupId === 'removed';
  const rows = whole && entries.length > 0
    ? [{
        key: 'whole',
        name: t(item.groupId === 'added' ? 'adjustments.entriesAdded' : 'adjustments.entries', { count: entries.length }),
        title: undefined,
        move: transition(entries[0]!),
      }]
    : entries.slice(0, ENTRY_ROWS).map((entry) => ({
        key: `${entry.kind}:${entry.entryId}`,
        name: entryName(entry),
        title: entry.entryId,
        move: transition(entry),
      }));
  return (
    <article className={styles.diff}>
      <div className={styles.diff__top}>
        <span aria-hidden="true" className={styles.dot} data-tone={item.groupId === 'removed' ? 'inactive' : 'changed'} />
        <strong>{localPreviewNodeLabelText(item.label, diffT)}</strong>
        {compact ? null : <span className={styles.tag}>{item.kind === 'core' ? diffT('node.core') : diffT('extension')}</span>}
      </div>
      <code>{code}</code>
      {(compact ? [] : rows).map((row) => (
        <div className={styles.diff__ent} key={row.key}>
          <span title={row.title}>{row.name}</span>
          <span>{row.move}</span>
        </div>
      ))}
      {!compact && !whole && entries.length > ENTRY_ROWS ? (
        <div className={styles.diff__ent}>
          <span>{t('adjustments.moreEntries', { count: entries.length - ENTRY_ROWS })}</span>
        </div>
      ) : null}
    </article>
  );
}

/** The adjustments as the design draws them: a heading per kind of change, then one card per item. */
export function ConfigurationDiffList({
  diff,
  variant = 'cards',
}: Readonly<{ diff: LocalPreviewUnifiedDiffViewModelV1; variant?: 'cards' | 'compact' }>) {
  const diffT = useTranslations(localPreviewWorkspaceMessages);
  if (!diff.summary.hasChanges) {
    return (
      <div className={styles.placeholder}>
        <span>{diffT('no_adjustments_yet')}</span>
        <span>{diffT('version_and_toggle_changes_appear_here_after_you_adjust_them')}</span>
      </div>
    );
  }
  return (
    <>
      {diff.groups.map((group) => (
        <section aria-label={diffT(`diff.group.${group.groupId}`)} className={styles.section} key={group.groupId}>
          <h4 className={styles.section__head}>{diffT(`diff.group.${group.groupId}`)}</h4>
          {group.items.map((item) => <DiffCard compact={variant === 'compact'} item={item} key={item.nodeId} />)}
        </section>
      ))}
    </>
  );
}
