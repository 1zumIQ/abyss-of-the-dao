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

import { DetailFailure } from '../DetailFailure';
import { contentFieldLabelKeys, type LoadDetail, type LocalPreviewEntryContentLoaders } from '../LocalPreviewEntryContentDiff';
import { replacementDiffRows } from './replacement-presentation';
import styles from './configuration.module.css';

type ChangesState =
  | Readonly<{ key: string; status: 'loading' }>
  | Readonly<{ key: string; status: 'ready'; detail: LocalPreviewReplacementBody | LocalPreviewRestoreChanges }>
  | Readonly<{ key: string; status: 'failed'; report: string | null }>;

/**
 * What saving writes over one built-in or patched entry as line diffs, read
 * from the Worker when it opens: a merged entry's combined body against the
 * published original, or a planned restore against the captured content.
 */
export function ConfigurationReplacementChanges({
  target,
  title,
  note,
  providers,
  loadDetail,
  reportFailure,
  onClose,
  checking,
}: Readonly<{
  target: LocalPreviewReplacementBody['target'];
  /** "Changes to Core 5.5.0". */
  title: string;
  note: string;
  /** Providers in merge order, by name and version. */
  providers: readonly string[];
  /** A restore's changes show field by field. */
  loadDetail: LoadDetail<Pick<LocalPreviewReplacementBody, 'target'>, LocalPreviewReplacementBody | LocalPreviewRestoreChanges>;
  reportFailure: LocalPreviewEntryContentLoaders['reportFailure'];
  onClose(): void;
  /** While the preview is checking, a pending read waits and starts again afterwards. */
  checking: boolean;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const key = `${target.packageId}\u0000${target.entryId}`;
  const [state, setState] = useState<ChangesState>({ key, status: 'loading' });
  const visible: ChangesState = state.key === key ? state : { key, status: 'loading' };

  if (checking && visible.status === 'failed') setState({ key, status: 'loading' });
  const loaded = visible.status === 'ready';

  // Closing the panel or another entry interrupts the read and aborts its request.
  useScopedEffect(() => (checking || loaded ? undefined : Effect.tryPromise({
    try: (signal) => loadDetail({ target: { packageId: target.packageId, entryId: target.entryId } }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (detail) => {
      setState({ key, status: 'ready', detail });
    },
    onFailure: (error) => { setState({ key, status: 'failed', report: reportFailure(error) }); },
  }))), [checking, key, loadDetail, loaded, reportFailure, target.entryId, target.packageId]);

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
      {visible.status === 'failed' ? (
        <DetailFailure
          className={styles.combined__note}
          message={explorerT('content_is_temporarily_unavailable_collapse_and_reopen_this_entry_if_i')}
          report={visible.report}
        />
      ) : sections === null ? (
        <p className={styles.combined__note} role="status">{explorerT('loading_content')}</p>
      ) : sections.length === 0 ? (
        <p className={styles.combined__note}>{t('restore.settingsOnly')}</p>
      ) : sections.map(({ label, blocks, rows }) => (
        <Fragment key={label}>
          {label === null ? null : <h5 className={styles.combined__field}>{label}</h5>}
          <LineDiff blocks={blocks} rows={rows} />
        </Fragment>
      ))}
    </section>
  );
}
