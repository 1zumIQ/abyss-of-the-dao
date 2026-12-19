'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { defineMessages } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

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

export const workshopMigrationHandoffMessages = defineMessages({
  en: {
    copying: 'Copying from {source}',
    dependencyConflict: 'Migration has a dependency conflict',
    conflictDetail: 'Removed bundles stay removed. Review the conflicting dependencies before saving.',
    copyingDescription: 'Reading the character, then checking {count} extensions.',
    copied: 'Preview from {source} ready',
    switches: 'Review the matching switches for installed bundles before saving. The source was unchanged.',
    skipped: 'No switches copied. Check the target card and installed bundles.',
    alreadySelected: 'All selected extensions are already in the preview.',
    copiedDescription: '{count} extensions added to the preview. Review, then save; the source worldbook is unchanged.',
    partlyCopied: 'Some extensions from {source} weren’t added',
    partlyCopiedDescription: '{added} of {total} added. Not added: {failed}. Review before saving.',
    blocked: 'Extensions not copied',
    'blocked.session-changed': 'The character or session changed. Restart from Settings › Migration.',
    'blocked.read-failed': 'Couldn’t read the character. Read it again, then restart from Settings › Migration.',
    'blocked.card-unsupported': 'Workshop doesn’t support this card.',
  },
  zh: {
    copying: '正在从 {source} 复制',
    dependencyConflict: '迁移存在依赖冲突',
    conflictDetail: '已卸载的内置 DLC 保持卸载。请检查预览中的依赖冲突，再确认保存。',
    copyingDescription: '正在读取角色，随后检查 {count} 个扩展。',
    copied: '{source} 的预览已就绪',
    switches: '请检查已安装内置 DLC 的匹配开关，再确认保存。来源未修改。',
    skipped: '未迁移开关，请检查目标角色卡和已安装的内置 DLC。',
    alreadySelected: '所选扩展均已在预览中。',
    copiedDescription: '已将 {count} 个扩展加入预览。检查后再保存；来源世界书不变。',
    partlyCopied: '部分 {source} 的扩展未加入',
    partlyCopiedDescription: '已加入 {added}/{total} 个扩展。未加入：{failed}。保存前请检查预览。',
    blocked: '未复制扩展',
    'blocked.session-changed': '角色或会话已变化，请从“设置 › 迁移”重新开始。',
    'blocked.read-failed': '无法读取当前角色，请重新读取后从“设置 › 迁移”重新开始。',
    'blocked.card-unsupported': '工坊不支持此角色卡。',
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
  // Claim each run synchronously; settling it wakes the effect to take the next source.
  const startedRun = useRef(-1);
  const [completedRuns, setCompletedRuns] = useState(0);
  const { analysis } = preview.state;
  const { bridge, operation } = preview.tavern;
  const sessionReady = bridge.status === 'ready'
    && analysis.reason !== 'initializing'
    && operation.status !== 'preparing'
    && operation.status !== 'applying';

  useEffect(() => {
    if (!pending || !sessionReady || migration === null || startedRun.current === completedRuns) return;
    const handoff = takeWorkshopMigrationHandoff();
    if (handoff === null) return;
    startedRun.current = completedRuns;
    const source = handoff.sourceLabel;
    const total = handoff.packages.length;
    const toastId = showToast({
      message: t('copying', { source }),
      description: t('copyingDescription', { count: total }),
      tone: 'info',
      persistent: true,
    });
    const present = (outcome: WorkshopPreviewMigrationOutcome) => {
      if (outcome.status === 'blocked') {
        if (outcome.feedbackReported) {
          if (toastId !== undefined) closeToast(toastId);
          return;
        }
        showToast({
          id: toastId,
          message: t('blocked'),
          description: t(`blocked.${outcome.reason}`),
          tone: 'warning',
          persistent: true,
        });
        return;
      }
      if (outcome.dependencyConflict) {
        showToast({
          id: toastId, message: t('dependencyConflict'), description: t('conflictDetail'), tone: 'warning', persistent: true,
        });
        return;
      }
      const packageSummary = outcome.failed.length === 0
        ? outcome.added.length === 0
          ? t('alreadySelected')
          : t('copiedDescription', { count: outcome.added.length })
        : t('partlyCopiedDescription', {
            added: outcome.added.length,
            total: outcome.added.length + outcome.failed.length,
            failed: outcome.failed.join(', '),
          });
      const description = outcome.switchPreview === undefined ? packageSummary
        : <>{total > 0 && packageSummary}<p>{t(outcome.switchPreview ? 'switches' : 'skipped')}</p></>;
      showToast({
        id: toastId,
        message: outcome.failed.length === 0 ? t('copied', { source }) : t('partlyCopied', { source }),
        description: outcome.failure
          ? <>{description}<p>{preview.presentMessage(outcome.failure.message, locale)}</p></>
          : description,
        actions: outcome.failure
          ? <LocalPreviewCopyFailureButton failure={workshopPreviewUiFailureDetails(outcome.failure)} />
          : undefined,
        tone: outcome.failed.length === 0 && outcome.switchPreview !== false ? 'success' : 'warning',
        persistent: true,
      });
    };
    void runPromise(portStep(() => migration.migratePackages(handoff)).pipe(
      Effect.match({
        onSuccess: present,
        onFailure: () => present({ status: 'blocked', reason: 'read-failed' }),
      }),
      Effect.ensuring(Effect.sync(() => {
        setCompletedRuns((count) => count + 1);
      })),
    ));
  }, [completedRuns, migration, pending, sessionReady, showToast, closeToast, t, locale, preview.presentMessage]);

  return null;
}
