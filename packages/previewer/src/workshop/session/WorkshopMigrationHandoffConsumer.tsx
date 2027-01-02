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
import { useReplaceGuard } from './useReplaceGuard';

export const workshopMigrationHandoffMessages = defineMessages({
  en: {
    copying: 'Copying from {source}',
    copyingDescription: 'Reading the character, then checking extensions ({count}).',
    copied: 'Preview from {source} ready',
    partlyCopied: 'Some content from {source} wasn’t added',
    nothingCopied: 'Nothing copied from {source}',
    dependencyConflict: 'Migration has a dependency conflict',
    conflictDetail: 'Resolve the conflicting dependencies in Checks before saving.',
    added: 'Extensions added to the preview: {count}.',
    present: 'Already in the preview: {count}.',
    uninstalled: 'Left out because this card has these built-in DLCs uninstalled: {names}.',
    failed: 'Not added: {names}.',
    failedReason: '{name} ({reason})',
    listSeparator: ', ',
    'reason.unavailable': 'not in the directory',
    'reason.preset-only-package': 'opening presets only',
    'reason.core-incompatible': 'doesn’t support this card version',
    'switches.staged': 'Built-in DLC switches now follow {source} in the preview. Found on this card: {matched} of {requested}.',
    'switches.unchanged': 'Built-in DLC switches already match {source}. Found on this card: {matched} of {requested}.',
    'switches.unmatched': 'No switches copied: this card has none of those built-in DLCs installed. Select its core on the map to review them.',
    'switches.held': 'Switches not copied. Resolve the problem, then copy them again from Settings › Migration.',
    'switches.not-applied': 'Switches not copied. Copy them again from Settings › Migration.',
    review: 'Review, then save. The source is unchanged.',
    nothingToSave: 'The migration added nothing to save. The source is unchanged.',
    blocked: 'Extensions not copied',
    'blocked.session-changed': 'The character or session changed. Restart from Settings › Migration.',
    'blocked.read-failed': 'Couldn’t read the character. Read it again, then restart from Settings › Migration.',
    'blocked.card-unsupported': 'This card can’t be used for migration. Check the card and its version.',
  },
  zh: {
    copying: '正在从 {source} 复制',
    copyingDescription: '正在读取角色，随后检查 {count} 个扩展。',
    copied: '{source} 的预览已就绪',
    partlyCopied: '{source} 有部分内容未加入',
    nothingCopied: '未从 {source} 复制任何内容',
    dependencyConflict: '迁移存在依赖冲突',
    conflictDetail: '请先在检查中解决依赖冲突，再保存。',
    added: '已将 {count} 个扩展加入预览。',
    present: '{count} 个扩展已在预览中。',
    uninstalled: '当前角色卡已卸载以下内置 DLC，因此未加入：{names}。',
    failed: '未加入：{names}。',
    failedReason: '{name}（{reason}）',
    listSeparator: '、',
    'reason.unavailable': '目录中不可用',
    'reason.preset-only-package': '仅含开局预设',
    'reason.core-incompatible': '不支持此角色卡版本',
    'switches.staged': '预览中的内置 DLC 开关已与 {source} 一致。当前角色卡匹配到 {matched}/{requested} 个。',
    'switches.unchanged': '内置 DLC 开关原本就与 {source} 一致。当前角色卡匹配到 {matched}/{requested} 个。',
    'switches.unmatched': '未迁移开关：当前角色卡没有安装对应的内置 DLC。在图中选择核心即可查看。',
    'switches.held': '未迁移开关。请先解决问题，再从「设置 › 迁移」重新复制。',
    'switches.not-applied': '未迁移开关。请从「设置 › 迁移」重新复制。',
    review: '检查后再保存。来源未修改。',
    nothingToSave: '本次迁移没有需要保存的内容。来源未修改。',
    blocked: '未复制扩展',
    'blocked.session-changed': '角色或会话已变化，请从「设置 › 迁移」重新开始。',
    'blocked.read-failed': '无法读取当前角色，请重新读取后从「设置 › 迁移」重新开始。',
    'blocked.card-unsupported': '此角色卡无法用于迁移，请检查所选角色卡及其版本。',
  },
});

type CompletedMigration = Extract<WorkshopPreviewMigrationOutcome, { status: 'completed' }>;
type MigrationFailure = CompletedMigration['failed'][number];

/** The reasons a player can act on; the copied report has every one. */
const failedReasonKeys: Partial<Record<NonNullable<MigrationFailure['reason']>, keyof typeof workshopMigrationHandoffMessages.en>> = {
  'package-unknown': 'reason.unavailable',
  'package-unavailable': 'reason.unavailable',
  'preset-only-package': 'reason.preset-only-package',
  'core-incompatible': 'reason.core-incompatible',
};

/** Whether the preview holds something new, and whether everything asked for reached it. */
function migrationResult({ added, failed, dependencyConflict, switches }: CompletedMigration) {
  const staged = added.length > 0 || switches?.result === 'staged';
  const complete = failed.length === 0 && !dependencyConflict
    && switches?.result !== 'held' && switches?.result !== 'not-applied';
  return {
    staged,
    complete,
    title: dependencyConflict ? 'dependencyConflict' as const
      : !staged ? 'nothingCopied' as const : complete ? 'copied' as const : 'partlyCopied' as const,
    tone: !complete ? 'warning' as const : staged ? 'success' as const : 'info' as const,
  };
}

/**
 * Consumes a copy migration handed over by the Settings dialog once the
 * Preview session can read Tavern, and reports what it added. The handoff is
 * taken exactly once, so a remount never repeats it. Declining to replace
 * unsaved work drops it.
 */
export function WorkshopMigrationHandoffConsumer({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(workshopMigrationHandoffMessages);
  const { locale } = useLocale();
  const migration = useWorkshopPreviewMigration();
  const { showToast, closeToast } = useToast();
  // Migration reads the character again, so it replaces this preview as Read again does.
  const { dialog, replace } = useReplaceGuard(preview, 'tavern');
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
    const report = (toastId: string | undefined, outcome: WorkshopPreviewMigrationOutcome) => {
      const detail = outcome.failure && <p>{preview.presentMessage(outcome.failure.message, locale)}</p>;
      if (outcome.status === 'blocked') {
        if (outcome.feedbackReported) {
          if (toastId !== undefined) closeToast(toastId);
          return;
        }
        showToast({
          id: toastId,
          message: t('blocked'),
          description: <>{t(`blocked.${outcome.reason}`)}{detail}</>,
          actions: outcome.failure && <LocalPreviewCopyFailureButton failure={workshopPreviewUiFailureDetails(outcome.failure)} />,
          tone: 'warning',
          persistent: true,
        });
        return;
      }
      const { added, present, uninstalled, failed, dependencyConflict, switches, failure } = outcome;
      const { title, tone, staged } = migrationResult(outcome);
      const failedName = ({ displayName, reason }: MigrationFailure) => {
        const key = reason && failedReasonKeys[reason];
        return key ? t('failedReason', { name: displayName, reason: t(key) }) : displayName;
      };
      const reports = [
        ...(failure ? [workshopPreviewUiFailureDetails(failure)] : []),
        ...failed.flatMap(({ packageId, reason }) => reason ? [{ code: `migration-${reason}`, packageId }] : []),
      ];
      showToast({
        id: toastId,
        message: t(title, { source }),
        description: (
          <>
            {added.length > 0 && <p>{t('added', { count: added.length })}</p>}
            {present.length > 0 && <p>{t('present', { count: present.length })}</p>}
            {uninstalled.length > 0 && <p>{t('uninstalled', { names: uninstalled.join(t('listSeparator')) })}</p>}
            {failed.length > 0 && <p>{t('failed', { names: failed.map(failedName).join(t('listSeparator')) })}</p>}
            {detail}
            {dependencyConflict && <p>{t('conflictDetail')}</p>}
            {switches && <p>{t(`switches.${switches.result}`, { source, matched: switches.matched, requested: switches.requested })}</p>}
            {!dependencyConflict && <p>{t(staged ? 'review' : 'nothingToSave')}</p>}
          </>
        ),
        actions: reports.length > 0 ? <LocalPreviewCopyFailureButton failure={reports} /> : undefined,
        tone,
        persistent: true,
      });
    };
    const settle = () => setCompletedRuns((count) => count + 1);
    replace(() => {
      const toastId = showToast({
        message: t('copying', { source }),
        description: t('copyingDescription', { count: handoff.packages.length }),
        tone: 'info',
        persistent: true,
      });
      void runPromise(portStep(() => migration.migratePackages(handoff)).pipe(
        // The report below reads the kind of the failure it shows.
        failWithRecordedDefects,
        Effect.match({
          onSuccess: (outcome) => report(toastId, outcome),
          onFailure: (error) => {
            const failure = reportWorkshopPreviewFailure(error, 'migrate_packages')?.error;
            report(toastId, { status: 'blocked', reason: failure ? 'read-failed' : 'session-changed', failure });
          },
        }),
        Effect.ensuring(Effect.sync(settle)),
      ));
    }, settle);
  }, [completedRuns, migration, pending, sessionReady, showToast, closeToast, t, locale, preview.presentMessage, replace]);

  return dialog;
}
