'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import type { LocalPreviewReplacementBody, LocalPreviewRestoreChanges } from '@daoyuan/previewer/view-model';
import { Button } from '@daoyuan/ui/button';
import { LineDiff } from '@daoyuan/ui/line-diff';
import { X } from 'lucide-react';
import { Fragment, useId } from 'react';

import { useDetailRead, type ReportReadFailure } from '../detail-read';
import { DetailFailure } from '../DetailFailure';
import { contentFieldLabelKeys, type LoadDetail } from '../LocalPreviewEntryContentDiff';
import { replacementDiffRows } from './replacement-presentation';
import styles from './configuration.module.css';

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
  reportFailure: ReportReadFailure;
  onClose(): void;
  /** While the preview is checking, a pending read waits and starts again afterwards. */
  checking: boolean;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const { packageId, entryId } = target;
  const { read, retry } = useDetailRead(`${packageId}\u0000${entryId}`, {
    load: signal => loadDetail({ target: { packageId, entryId } }, { signal }),
    reportFailure,
    checking,
  });

  const sections = read.status !== 'ready' ? null : 'changes' in read.detail
    ? read.detail.changes.map(({ fieldId, before, after }) => ({
        label: explorerT(contentFieldLabelKeys[fieldId]), ...replacementDiffRows(before, after, [], t),
      }))
    : [{ label: null, ...replacementDiffRows(read.detail.original, read.detail.body, providers, t) }];
  return (
    <section aria-labelledby={headingId} className={styles.combined} tabIndex={-1}>
      <header className={styles.combined__head}>
        <h4 id={headingId}>{title}</h4>
        <Button aria-label={t('replacement.hideChanges')} onClick={onClose} size="icon-xs" type="button" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </header>
      <p className={styles.combined__note}>{note}</p>
      {read.status === 'failed' ? (
        <DetailFailure
          className={styles.combined__note}
          failure={read}
          message={explorerT('content_could_not_be_loaded')}
          onRetry={retry}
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
