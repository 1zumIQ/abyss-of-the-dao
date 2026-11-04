'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import {
  hasWorkshopMigrationHandoff,
  subscribeWorkshopMigrationHandoff,
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { useToast } from '@daoyuan/ui/toast';

import {
  useWorkshopPreviewMigration,
  type WorkshopPreviewContextValue,
  type WorkshopPreviewMigrationOutcome,
} from './WorkshopPreviewSession';
import { LocalPreviewCopyFailureButton } from './WorkshopPreviewFailureNotices';
import { workshopPreviewUiFailureDetails } from './failure-details';

const MIGRATION_TOAST_ID = 'workshop-migration-handoff';

const workshopMigrationHandoffMessages = defineMessages({
  en: {
    copying: 'Copying extensions from {source}',
    copyingDescription: 'Reading the current character, then adding {count} extensions to the preview.',
    copied: 'Extensions from {source} are ready to review',
    copiedDescription: 'Added {count} extensions to the preview. Review the result, then save it to SillyTavern; the old installation is not changed.',
    partlyCopied: 'Some extensions from {source} could not be added',
    partlyCopiedDescription: 'Added {added} of {total} extensions. Not added: {failed}. Review the preview before saving it to SillyTavern.',
    blocked: 'Extensions were not copied',
    'blocked.session-changed': 'The SillyTavern character or session changed after you chose the source. Open Settings › Migration and start again.',
    'blocked.read-failed': 'The current character could not be read. Read it again, then start the migration again from Settings › Migration.',
    'blocked.card-unsupported': 'This character card is not supported by Workshop.',
    'blocked.installation-present': 'The current character already has a Workshop installation, so nothing was added. Use Settings › Migration to resolve it first.',
  },
  zh: {
    copying: '正在从 {source} 复制扩展',
    copyingDescription: '正在读取当前角色，随后会将 {count} 个扩展加入预览。',
    copied: '已可检查从 {source} 复制的扩展',
    copiedDescription: '已将 {count} 个扩展加入预览。请检查结果后再保存到 SillyTavern；旧安装不会被修改。',
    partlyCopied: '部分来自 {source} 的扩展未能加入',
    partlyCopiedDescription: '已加入 {added}/{total} 个扩展。未加入：{failed}。保存到 SillyTavern 前请先检查预览。',
    blocked: '未复制扩展',
    'blocked.session-changed': '选择来源后 SillyTavern 角色或会话已变化。请打开“设置 › 迁移”重新开始。',
    'blocked.read-failed': '无法读取当前角色。请重新读取后，再从“设置 › 迁移”重新开始迁移。',
    'blocked.card-unsupported': '工坊不支持此角色卡。',
    'blocked.installation-present': '当前角色已有工坊安装，因此没有加入任何扩展。请先在“设置 › 迁移”中处理。',
  },
});

/**
 * Consumes a copy migration handed over by the Settings dialog once the
 * Preview session can read Tavern, and reports what it added. The handoff is
 * taken exactly once, so a remount never repeats it.
 */
export function WorkshopMigrationHandoffConsumer({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(workshopMigrationHandoffMessages);
  const { locale } = useLocale();
  const migration = useWorkshopPreviewMigration();
  const { showToast, closeToast } = useToast();
  const pending = useSyncExternalStore(
    subscribeWorkshopMigrationHandoff,
    hasWorkshopMigrationHandoff,
    () => false,
  );
  const running = useRef(false);
  const { analysis } = preview.state;
  const { bridge, operation } = preview.tavern;
  const sessionReady = bridge.status === 'ready'
    && analysis.reason !== 'initializing'
    && operation.status !== 'preparing'
    && operation.status !== 'applying';

  useEffect(() => {
    if (!pending || !sessionReady || migration === null || running.current) return;
    const handoff = takeWorkshopMigrationHandoff();
    if (handoff === null) return;
    running.current = true;
    const source = handoff.sourceLabel;
    const total = handoff.packages.length;
    showToast({
      id: MIGRATION_TOAST_ID,
      message: t('copying', { source }),
      description: t('copyingDescription', { count: total }),
      tone: 'info',
      persistent: true,
    });
    const present = (outcome: WorkshopPreviewMigrationOutcome) => {
      if (outcome.status === 'blocked') {
        if (outcome.feedbackReported) {
          closeToast(MIGRATION_TOAST_ID);
          return;
        }
        showToast({
          id: MIGRATION_TOAST_ID,
          message: t('blocked'),
          description: t(`blocked.${outcome.reason}`),
          tone: 'warning',
          persistent: true,
        });
        return;
      }
      const description = outcome.failed.length === 0
        ? t('copiedDescription', { count: outcome.added.length })
        : t('partlyCopiedDescription', {
            added: outcome.added.length,
            total,
            failed: outcome.failed.join(', '),
          });
      showToast({
        id: MIGRATION_TOAST_ID,
        message: outcome.failed.length === 0 ? t('copied', { source }) : t('partlyCopied', { source }),
        description: outcome.failure
          ? <>{description}<p>{preview.presentMessage(outcome.failure.message, locale)}</p></>
          : description,
        actions: outcome.failure
          ? <LocalPreviewCopyFailureButton failure={workshopPreviewUiFailureDetails(outcome.failure)} />
          : undefined,
        tone: outcome.failed.length === 0 ? 'success' : 'warning',
        persistent: true,
      });
    };
    void migration.migratePackages(handoff)
      .then(present, () => present({ status: 'blocked', reason: 'read-failed' }))
      .finally(() => {
        running.current = false;
      });
  }, [migration, pending, sessionReady, showToast, closeToast, t, locale, preview.presentMessage]);

  return null;
}
