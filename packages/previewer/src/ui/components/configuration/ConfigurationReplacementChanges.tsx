'use client';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import type { LocalPreviewReplacementBody } from '@daoyuan/previewer/view-model';
import { Button } from '@daoyuan/ui/button';
import { LineDiff } from '@daoyuan/ui/line-diff';
import * as Effect from 'effect/Effect';
import { X } from 'lucide-react';
import { useId, useState } from 'react';

import type { LocalPreviewEntryContentDiffProps } from '../LocalPreviewEntryContentDiff';
import { replacementDiffRows } from './replacement-presentation';
import styles from './configuration.module.css';

type ChangesState =
  | Readonly<{ key: string; status: 'loading' }>
  | Readonly<{ key: string; status: 'ready'; detail: LocalPreviewReplacementBody }>
  | Readonly<{ key: string; status: 'failed' }>;

/**
 * A merged patched entry's changes: its combined body against the published
 * original as a line diff, read from the Worker when it opens.
 */
export function ConfigurationReplacementChanges({
  target,
  title,
  providers,
  loadDetail,
  onClose,
}: Readonly<{
  target: LocalPreviewReplacementBody['target'];
  /** "Changes to Core 5.5.0". */
  title: string;
  /** Providers in merge order, by name and version. */
  providers: readonly string[];
  loadDetail: LocalPreviewEntryContentDiffProps['loadDetail'];
  onClose(): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const key = `${target.packageId}\u0000${target.entryId}`;
  const [state, setState] = useState<ChangesState>({ key, status: 'loading' });
  const visible: ChangesState = state.key === key ? state : { key, status: 'loading' };

  // Closing the panel or another entry interrupts the read and aborts its request.
  useScopedEffect(() => Effect.tryPromise({
    try: (signal) => loadDetail({ target: { packageId: target.packageId, entryId: target.entryId } }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (detail) => {
      setState('body' in detail ? { key, status: 'ready', detail } : { key, status: 'failed' });
    },
    onFailure: () => { setState({ key, status: 'failed' }); },
  })), [key, loadDetail, target.entryId, target.packageId]);

  const diff = visible.status === 'ready'
    ? replacementDiffRows(visible.detail.original, visible.detail.body, providers, t)
    : null;
  return (
    <section aria-labelledby={headingId} className={styles.combined}>
      <header className={styles.combined__head}>
        <h4 id={headingId}>{title}</h4>
        <Button aria-label={t('replacement.hideChanges')} onClick={onClose} size="icon-xs" type="button" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </header>
      <p className={styles.combined__note}>{t('replacement.changesNote')}</p>
      {diff ? (
        <LineDiff blocks={diff.blocks} rows={diff.rows} />
      ) : visible.status === 'loading' ? (
        <p className={styles.combined__note} role="status">{explorerT('loading_content')}</p>
      ) : (
        <p className={styles.combined__note} role="alert">
          {explorerT('content_is_temporarily_unavailable_collapse_and_reopen_this_entry_if_i')}
        </p>
      )}
    </section>
  );
}
