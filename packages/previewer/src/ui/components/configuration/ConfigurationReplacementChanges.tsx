'use client';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import type { LocalPreviewReplacementBody, LocalPreviewRestoreChanges } from '@daoyuan/previewer/view-model';
import { Button } from '@daoyuan/ui/button';
import { LineDiff } from '@daoyuan/ui/line-diff';
import * as Effect from 'effect/Effect';
import { X } from 'lucide-react';
import { Fragment, useId, useState } from 'react';

import { contentFieldLabelKeys, type LocalPreviewEntryContentDiffProps } from '../LocalPreviewEntryContentDiff';
import { replacementDiffRows } from './replacement-presentation';
import styles from './configuration.module.css';

type ChangesState =
  | Readonly<{ key: string; status: 'loading' }>
  | Readonly<{ key: string; status: 'ready'; detail: LocalPreviewReplacementBody | LocalPreviewRestoreChanges }>
  | Readonly<{ key: string; status: 'failed' }>;

/**
 * What saving writes over one built-in or patched entry as line diffs, read
 * from the Worker when it opens: a merged entry's combined body against the
 * published original, or a planned restore against the captured content.
 */
export function ConfigurationReplacementChanges({
  target,
  title,
  note,
  restore = false,
  providers,
  loadDetail,
  onClose,
}: Readonly<{
  target: LocalPreviewReplacementBody['target'];
  /** "Changes to Core 5.5.0". */
  title: string;
  note: string;
  /** Show what the entry's planned restore changes, field by field. */
  restore?: boolean;
  /** Providers in merge order, by name and version. */
  providers: readonly string[];
  loadDetail: LocalPreviewEntryContentDiffProps['loadDetail'];
  onClose(): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const key = `${target.packageId}\u0000${target.entryId}\u0000${restore}`;
  const [state, setState] = useState<ChangesState>({ key, status: 'loading' });
  const visible: ChangesState = state.key === key ? state : { key, status: 'loading' };

  // Closing the panel or another entry interrupts the read and aborts its request.
  useScopedEffect(() => Effect.tryPromise({
    try: (signal) => loadDetail({
      target: { packageId: target.packageId, entryId: target.entryId }, ...(restore && { restore }),
    }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (detail) => {
      setState('fields' in detail ? { key, status: 'failed' } : { key, status: 'ready', detail });
    },
    onFailure: () => { setState({ key, status: 'failed' }); },
  })), [key, loadDetail, restore, target.entryId, target.packageId]);

  const sections = visible.status !== 'ready' ? null : 'changes' in visible.detail
    ? visible.detail.changes.map(({ fieldId, before, after }) => ({
        label: explorerT(contentFieldLabelKeys[fieldId]), ...replacementDiffRows(before, after, [], t),
      }))
    : [{ label: null, ...replacementDiffRows(visible.detail.original, visible.detail.body, providers, t) }];
  return (
    <section aria-labelledby={headingId} className={styles.combined}>
      <header className={styles.combined__head}>
        <h4 id={headingId}>{title}</h4>
        <Button aria-label={t('replacement.hideChanges')} onClick={onClose} size="icon-xs" type="button" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </header>
      <p className={styles.combined__note}>{note}</p>
      {sections?.length === 0 ? (
        <p className={styles.combined__note}>{t('restore.settingsOnly')}</p>
      ) : sections ? sections.map(({ label, blocks, rows }) => (
        <Fragment key={label}>
          {label === null ? null : <h5 className={styles.combined__field}>{label}</h5>}
          <LineDiff blocks={blocks} rows={rows} />
        </Fragment>
      )) : visible.status === 'loading' ? (
        <p className={styles.combined__note} role="status">{explorerT('loading_content')}</p>
      ) : (
        <p className={styles.combined__note} role="alert">
          {explorerT('content_is_temporarily_unavailable_collapse_and_reopen_this_entry_if_i')}
        </p>
      )}
    </section>
  );
}
