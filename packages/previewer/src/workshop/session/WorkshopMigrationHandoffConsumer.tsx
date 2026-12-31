'use client';

import * as Effect from 'effect/Effect';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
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
import { reportWorkshopPreviewFailure, workshopPreviewUiFailureDetails } from './failure-details';
import type { WorkshopPreviewUiError } from './failure-policy';

export const workshopMigrationHandoffMessages = defineMessages({
  en: {
    copying: 'Copying from {source}',
    dependencyConflict: 'Migration has a dependency conflict',
    conflictDetail: 'Removed built-in DLCs stay removed. Review the conflicting dependencies before saving.',
    copyingDescription: 'Reading the character, then checking extensions ({count}).',
    copied: 'Preview from {source} ready',
    switches: 'Review the matching switches for installed built-in DLCs before saving. The source was unchanged.',
    skipped: 'No switches copied. Check the target card and installed built-in DLCs.',
    alreadySelected: 'All selected extensions are already in the preview.',
    copiedDescription: 'Extensions added to the preview: {count}. Review, then save; the source worldbook is unchanged.',
    partlyCopied: 'Some extensions from {source} weren’t added',
    partlyCopiedDescription: '{added} of {total} added. Not added: {failed}. Review before saving.',
    failedReason: '{name} ({reason})',
    listSeparator: ', ',
    'reason.unavailable': 'not in the directory',
    'reason.preset-only-package': 'opening presets only',
    'reason.core-incompatible': 'doesn’t support this card version',
    blocked: 'Extensions not copied',
    'blocked.session-changed': 'The character or session changed. Restart from Settings › Migration.',
    'blocked.read-failed': 'Couldn’t read the character. Read it again, then restart from Settings › Migration.',
    'blocked.card-unsupported': 'This card can’t be used for migration. Check the card and its version.',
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
    partlyCopied: '{source} 有部分扩展未加入',
    partlyCopiedDescription: '已加入 {added}/{total} 个扩展。未加入：{failed}。保存前请检查预览。',
    failedReason: '{name}（{reason}）',
    listSeparator: '、',
    'reason.unavailable': '目录中不可用',
    'reason.preset-only-package': '仅含开局预设',
    'reason.core-incompatible': '不支持此角色卡版本',
    blocked: '未复制扩展',
    'blocked.session-changed': '角色或会话已变化，请从「设置 › 迁移」重新开始。',
    'blocked.read-failed': '无法读取当前角色，请重新读取后从「设置 › 迁移」重新开始。',
    'blocked.card-unsupported': '此角色卡无法用于迁移，请检查所选角色卡及其版本。',
  },
});

type MigrationFailure = Extract<WorkshopPreviewMigrationOutcome, { status: 'completed' }>['failed'][number];

/** The reasons a player can act on; any other one is shown as its code. */
const failedReasonKeys: Partial<Record<NonNullable<MigrationFailure['reason']>, keyof typeof workshopMigrationHandoffMessages.en>> = {
  'package-unknown': 'reason.unavailable',
  'package-unavailable': 'reason.unavailable',
  'preset-only-package': 'reason.preset-only-package',
  'core-incompatible': 'reason.core-incompatible',
};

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
    const failureContent = (failure: WorkshopPreviewUiError | undefined) => ({
      detail: failure && <p>{preview.presentMessage(failure.message, locale)}</p>,
      actions: failure && <LocalPreviewCopyFailureButton failure={workshopPreviewUiFailureDetails(failure)} />,
    });
    const failedName = ({ displayName, reason }: MigrationFailure) => {
      if (reason === undefined) return displayName;
      const key = failedReasonKeys[reason];
      return t('failedReason', { name: displayName, reason: key === undefined ? reason : t(key) });
    };
    const present = (outcome: WorkshopPreviewMigrationOutcome) => {
      const { detail, actions } = failureContent(outcome.failure);
      if (outcome.status === 'blocked') {
        if (outcome.feedbackReported) {
          if (toastId !== undefined) closeToast(toastId);
          return;
        }
        showToast({
          id: toastId,
          message: t('blocked'),
          description: <>{t(`blocked.${outcome.reason}`)}{detail}</>,
          actions,
          tone: 'warning',
          persistent: true,
        });
        return;
      }
      const { added, failed, dependencyConflict, switchPreview } = outcome;
      const packageSummary = failed.length === 0
        ? added.length === 0
          ? t('alreadySelected')
          : t('copiedDescription', { count: added.length })
        : t('partlyCopiedDescription', {
            added: added.length,
            total: added.length + failed.length,
            failed: failed.map(failedName).join(t('listSeparator')),
          });
      const complete = failed.length === 0 && !dependencyConflict;
      showToast({
        id: toastId,
        message: dependencyConflict ? t('dependencyConflict') : t(complete ? 'copied' : 'partlyCopied', { source }),
        description: (
          <>
            {(total > 0 || switchPreview === undefined) && packageSummary}
            {dependencyConflict && <p>{t('conflictDetail')}</p>}
            {switchPreview !== undefined && <p>{t(switchPreview ? 'switches' : 'skipped')}</p>}
            {detail}
          </>
        ),
        actions,
        tone: complete && switchPreview !== false ? 'success' : 'warning',
        persistent: true,
      });
    };
    void runPromise(portStep(() => migration.migratePackages(handoff)).pipe(
      // The report below reads the kind of the failure it shows.
      failWithRecordedDefects,
      Effect.match({
        onSuccess: present,
        onFailure: (error) => {
          const failure = reportWorkshopPreviewFailure(error, 'migrate_packages')?.error;
          present({ status: 'blocked', reason: failure ? 'read-failed' : 'session-changed', failure });
        },
      }),
      Effect.ensuring(Effect.sync(() => {
        setCompletedRuns((count) => count + 1);
      })),
    ));
  }, [completedRuns, migration, pending, sessionReady, showToast, closeToast, t, locale, preview.presentMessage]);

  return null;
}
