'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { useId, ViewTransition, type ReactNode } from 'react';

import type {
  LocalPreviewInteractionEntryV1,
} from '@/modules/local-preview/view-model';

import { LocalPreviewStatusPoint } from './LocalPreviewStatusPoint';
import {
  enabledLabel,
  enabledTone,
  entryFacts,
  entryKindLabel,
  entryTitle,
} from './entry-presentation';
import styles from './local-preview-inspector.module.css';

interface LocalPreviewEntryCardProps {
  entry: LocalPreviewInteractionEntryV1;
  ownerKind: 'component' | 'package';
  /** Disable mutation actions while checks or another mutation are pending. */
  mutationDisabled: boolean;
  detailOpen: boolean;
  /** Render the expanded content diff below the entry card footer. */
  detailPanel: ReactNode;
  onToggleDetail(): void;
  onSwitchToggle(next: boolean): void;
  onResetSwitchDefault(): void;
  onRestoreOriginal(): void;
}

export function LocalPreviewEntryCard({
  entry,
  ownerKind,
  mutationDisabled,
  detailOpen,
  detailPanel,
  onToggleDetail,
  onSwitchToggle,
  onResetSwitchDefault,
  onRestoreOriginal,
}: LocalPreviewEntryCardProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const title = entryTitle(entry);
  const detailPanelId = useId();
  const facts = entryFacts(entry, t);
  const unchanged = facts.length === 1 && facts[0]?.summary === true;
  const switchAvailable = entry.editable && entry.enabled.next !== null;
  const canRestoreOriginal = ownerKind === 'package'
    && entry.content.canRestoreOriginal;
  const hasActions = canRestoreOriginal || entry.content.detailAvailable;

  return (
    <ViewTransition
      default="none"
      update={{ 'preview-entry': styles.entryTransition, default: 'none' }}
    >
      <article
        className={styles.nodeInspectorEntry}
        data-detail-open={detailOpen || undefined}
        data-enabled={entry.enabled.next === null
          ? 'unknown'
          : entry.enabled.next ? 'true' : 'false'}
        data-state={unchanged ? 'unchanged' : 'changed'}
      >
        <div className={styles.nodeInspectorEntry__head}>
          <div className={styles.nodeInspectorEntry__identity}>
            <Badge className={styles.nodeInspectorEntry__kind} variant="outline">
              {entryKindLabel(entry.kind, t)}
            </Badge>
            <h4 title={entry.entryId}>{title}</h4>
          </div>
          <div className={styles.nodeInspectorEntry__headActions}>
            {switchAvailable ? (
              <Button
                aria-checked={entry.enabled.next === true}
                aria-label={t("value_toggle", { value1: title })}
                className={styles.nodeInspectorEntry__switch}
                disabled={mutationDisabled}
                onClick={() => onSwitchToggle(entry.enabled.next !== true)}
                role="switch"
                size="xs"
                type="button"
                variant="outline"
              >
                <LocalPreviewStatusPoint
                  className={styles.nodeInspectorEntry__statePoint}
                  decorative
                  label={enabledLabel(entry.enabled.next, t)}
                  tone={enabledTone(entry.enabled.next)}
                />
                {enabledLabel(entry.enabled.next, t)}
              </Button>
            ) : (
              <Badge
                className={styles.nodeInspectorEntry__switchStatus}
                variant="outline"
              >
                <LocalPreviewStatusPoint
                  className={styles.nodeInspectorEntry__statePoint}
                  decorative
                  label={enabledLabel(entry.enabled.next, t)}
                  tone={enabledTone(entry.enabled.next)}
                />
                {enabledLabel(entry.enabled.next, t)}
              </Badge>
            )}
            {entry.canResetSwitchDefault ? (
              <Button
                aria-label={t("restore_value_default_toggle", { value1: title })}
                disabled={mutationDisabled}
                onClick={onResetSwitchDefault}
                size="icon-xs"
                title={t("restore_default_toggle")}
                type="button"
                variant="ghost"
              >
                <RotateCcw />
              </Button>
            ) : null}
          </div>
        </div>

        <footer className={styles.nodeInspectorEntry__foot}>
          <dl className={styles.nodeInspectorEntry__facts}>
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt className={fact.summary ? 'sr-only' : undefined}>{fact.label}</dt>
                <dd className={fact.summary ? styles.nodeInspectorEntry__summary : undefined}>
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
          {hasActions ? (
            <div className={styles.nodeInspectorEntry__actions}>
              {canRestoreOriginal ? (
                <Button
                  disabled={mutationDisabled}
                  onClick={onRestoreOriginal}
                  size="xs"
                  type="button"
                  variant="ghost"
                >
                  {t("restore_original")}</Button>
              ) : null}
              {entry.content.detailAvailable ? (
                <Button
                  aria-controls={detailOpen ? detailPanelId : undefined}
                  aria-expanded={detailOpen}
                  className={styles.nodeInspectorEntry__toggle}
                  onClick={onToggleDetail}
                  size="xs"
                  type="button"
                  variant="ghost"
                >
                  <ChevronDown aria-hidden />
                  {t("view_content_changes")}</Button>
              ) : null}
            </div>
          ) : null}
        </footer>

        {detailOpen ? (
          <div id={detailPanelId}>
            {detailPanel}
          </div>
        ) : null}
      </article>
    </ViewTransition>
  );
}
