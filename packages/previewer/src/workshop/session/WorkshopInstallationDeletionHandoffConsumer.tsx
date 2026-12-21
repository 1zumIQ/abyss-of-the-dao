'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { defineMessages } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import {
  workshopInstallationDeletionHandoff,
  type WorkshopInstallationDeletionHandoff,
} from '@daoyuan/previewer/workshop/client/installation-deletion-handoff';
import { useToast } from '@daoyuan/ui/toast';

import {
  useWorkshopPreviewInstallationDeletion,
  type WorkshopPreviewContextValue,
  type WorkshopPreviewInstallationDeletionOutcome,
} from './WorkshopPreviewSession';
import { LocalPreviewCopyFailureButton } from './WorkshopPreviewFailureNotices';
import { workshopPreviewUiFailureDetails } from './failure-details';
import { useWorkshopHandoffRuns } from './useWorkshopHandoffRuns';

export const workshopInstallationDeletionHandoffMessages = defineMessages({
  en: {
    deleting: 'Deleting {name}',
    deletingDescription: 'Reading the character, then removing its extensions from the preview.',
    ready: 'Deletion of {name} ready to review',
    readyDescription: 'Every extension was removed from the preview. Save to restore replaced entries, remove its Regexes and Scripts, and delete the worldbook.',
    partly: 'Some extensions of {name} are still in the preview',
    partlyDescription: '{remaining} extensions couldn’t be removed. A save keeps the worldbook while the preview installs any extension.',
    blocked: 'Installation not deleted',
    'blocked.session-changed': 'The character or session changed. Restart from Settings › Migration.',
    'blocked.read-failed': 'Couldn’t read the character. Read it again, then restart from Settings › Migration.',
    'blocked.card-unsupported': 'Workshop doesn’t support this card.',
  },
  zh: {
    deleting: '正在删除 {name}',
    deletingDescription: '正在读取角色，随后从预览中卸载全部扩展。',
    ready: '{name} 的删除预览已就绪',
    readyDescription: '已从预览中卸载全部扩展。保存后将还原被替换的条目，移除其正则和脚本，并删除该世界书。',
    partly: '{name} 仍有扩展留在预览中',
    partlyDescription: '{remaining} 个扩展未能卸载。预览中仍安装扩展时，保存会保留该世界书。',
    blocked: '未删除安装',
    'blocked.session-changed': '角色或会话已变化，请从“设置 › 迁移”重新开始。',
    'blocked.read-failed': '无法读取当前角色，请重新读取后从“设置 › 迁移”重新开始。',
    'blocked.card-unsupported': '工坊不支持此角色卡。',
  },
});

/**
 * Consumes an installation deletion handed over by the Settings dialog once
 * the Preview session can read Tavern, and reports what left the preview.
 * The handoff is taken exactly once, so a remount never repeats it.
 */
export function WorkshopInstallationDeletionHandoffConsumer({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(workshopInstallationDeletionHandoffMessages);
  const { locale } = useLocale();
  const deletion = useWorkshopPreviewInstallationDeletion();
  const { showToast, closeToast } = useToast();

  useWorkshopHandoffRuns(workshopInstallationDeletionHandoff, preview, deletion && ((handoff: WorkshopInstallationDeletionHandoff) => {
    const name = handoff.worldbookName;
    const toastId = showToast({
      message: t('deleting', { name }),
      description: t('deletingDescription'),
      tone: 'info',
      persistent: true,
    });
    const present = (outcome: WorkshopPreviewInstallationDeletionOutcome) => {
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
      const complete = outcome.remaining === 0;
      const description = complete ? t('readyDescription') : t('partlyDescription', { remaining: outcome.remaining });
      showToast({
        id: toastId,
        message: complete ? t('ready', { name }) : t('partly', { name }),
        description: outcome.failure
          ? <>{description}<p>{preview.presentMessage(outcome.failure.message, locale)}</p></>
          : description,
        actions: outcome.failure
          ? <LocalPreviewCopyFailureButton failure={workshopPreviewUiFailureDetails(outcome.failure)} />
          : undefined,
        tone: complete ? 'success' : 'warning',
        persistent: true,
      });
    };
    return portStep(() => deletion.deleteInstallation(handoff)).pipe(Effect.match({
      onSuccess: present,
      onFailure: () => present({ status: 'blocked', reason: 'read-failed' }),
    }));
  }));

  return null;
}
