'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { useCallback, useState, type ReactNode } from 'react';

import type { WorkshopPreviewContextValue } from './WorkshopPreviewContexts';

export const replaceMessages = defineMessages({
  en: {
    title: 'Replace this preview?',
    discards: 'Your unsaved work in this preview will be discarded. Nothing has been written yet.',
    items: 'Changed items: {count}',
    steps: 'Undo steps: {count}',
    prepared: 'The save waiting for your confirmation',
    confirmTavern: 'Discard and read',
    confirmFile: 'Discard and replace',
    keep: 'Keep this preview',
  },
  zh: {
    title: '替换当前预览？',
    discards: '当前预览中未保存的内容会被丢弃。这些内容尚未写入。',
    items: '改动内容：{count} 项',
    steps: '撤销记录：{count} 步',
    prepared: '等待确认的保存',
    confirmTavern: '丢弃并读取',
    confirmFile: '丢弃并替换',
    keep: '保留当前预览',
  },
});

type Replacement = Readonly<{ run(): void; cancelled?(): void }>;

/**
 * Asks before the user replaces a card with adjustments or a prepared save. Work that the last read or save already
 * took with it is not asked about again, so an unchanged retry after a failure runs at once.
 */
export function useReplaceGuard({ state, revision, tavern }: WorkshopPreviewContextValue, surface: ConfigurationSurface): Readonly<{
  dialog: ReactNode;
  /** Whether replacing the card now would lose work, for a read that nobody asked for. */
  losing: boolean;
  replace(run: () => void, cancelled?: () => void): void;
}> {
  const t = useTranslations(replaceMessages);
  const [asking, setAsking] = useState<Replacement | null>(null);
  const [open, setOpen] = useState(false);
  const prepared = tavern.operation.status === 'prepared';
  const { undoDepth, projection: { diff: { summary } } } = state;
  const losing = state.card !== null && (prepared || (undoDepth > 0 && tavern.spentRevision !== revision));
  const replace = useCallback((run: () => void, cancelled?: () => void) => {
    if (!losing) return run();
    setAsking({ run, ...(cancelled && { cancelled }) });
    setOpen(true);
  }, [losing]);
  return {
    losing,
    replace,
    dialog: asking && (
      <ConfirmDialog
        cancelLabel={t('keep')}
        confirmLabel={t(surface === 'tavern' ? 'confirmTavern' : 'confirmFile')}
        description={t('discards')}
        onConfirm={() => {
          setOpen(false);
          asking.run();
        }}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) asking.cancelled?.();
        }}
        open={open}
        title={t('title')}
      >
        <ul className="m-0 grid list-disc gap-1 ps-5 text-sm">
          {summary.changedNodes > 0 ? <li>{t('items', { count: summary.changedNodes })}</li> : null}
          {undoDepth > 0 ? <li>{t('steps', { count: undoDepth })}</li> : null}
          {prepared ? <li>{t('prepared')}</li> : null}
        </ul>
      </ConfirmDialog>
    ),
  };
}
