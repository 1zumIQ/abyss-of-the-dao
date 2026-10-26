'use client';

import {
  defineMessages,
  translate,
  type Locale,
  type MessageParameters,
} from '@daoyuan/i18n/core';

import type {
  LocalSnapshotDecodeErrorCode,
  LocalSnapshotResourceViolation,
} from '@daoyuan/previewer/domain/errors';
import type { WorkshopTavernApplyPlanFailureReasonV1 } from '@daoyuan/previewer/domain/tavern-apply-rejection';
import type { LocalPreviewProfileViolationV1 } from '@daoyuan/previewer/view-model';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import type { WorkshopRegistrySnapshotFailureReason } from '@daoyuan/domain/registry/consumer-failure';

const workshopPreviewFailureMessages = defineMessages({
  en: {
    titled: '{title}. {description}',
    presetOnlyPackage: 'Select these presets in the opening settings; no installation is needed.',
    cardInvalid: 'Import failed. Export the character card as JSON from SillyTavern and try again.',
    snapshotExpired: 'This preview expired. Refresh the page and retry.',
    sessionEnded: 'This preview ended. Refresh the page and retry.',
    checkIncomplete: 'Checks incomplete. Some content failed to load. Retry.',
    checkEngineUnavailable: 'Checks could not start. Retry or refresh the page.',
    checkEngineFailed: 'Checks failed. This adjustment was not applied; retry.',
    tavernPlanRejected: 'The SillyTavern save plan was rejected: {reason}.{subject} SillyTavern was not modified. {next}',
    'tavernPlanNext.recheck': 'Check again to reload the release information.',
    'tavernPlanNext.reread': 'Read the current character again; if the same check fails, copy the diagnostics when reporting it.',
    tavernPlanInvalid: 'Some entries could not be identified. Read the character again and check for duplicate entries.',
    tavernBaselineRefreshRequired: 'Applied to Tavern, but the resulting state could not be loaded. Read the current character again.',
    'artifact.authorizationRequired': 'Your login session expired. Nothing was applied; sign in again and retry.',
    'artifact.permissionDenied': 'You do not have permission to download this content. Nothing was applied.',
    'artifact.releaseUnavailable': 'This version is no longer available. Nothing was applied; reload the directory and choose another version.',
    'artifact.rateLimited': 'Download requests are too frequent. Nothing was applied; retry later.',
    'artifact.rateLimitedWait': 'Download requests are too frequent. Nothing was applied; wait {seconds} seconds and retry.',
    'artifact.downloadExpired': 'Download authorization failed. Nothing was applied; try downloading again.',
    'artifact.unavailable': 'Installation content is temporarily unavailable. Nothing was applied; retry later.',
    'artifact.unavailableWait': 'Installation content is temporarily unavailable. Nothing was applied; wait {seconds} seconds and retry.',
    'artifact.invalid': 'Installation content failed validation. Nothing was applied; read it again and retry.',
    'artifact.verification.http': 'Download failed. Nothing was applied; reload the directory and retry.',
    'artifact.verification.response-format': 'The downloaded content could not be read. Nothing was applied; try again later.',
    'artifact.verification.response-decode': 'The download could not be started. Nothing was applied; try again later.',
    'artifact.verification.byte-length': 'The download is incomplete. Nothing was applied; download again.',
    'artifact.verification.digest': 'The download could not be verified. Nothing was applied; download again.',
    'artifact.verification.release-mismatch': 'The downloaded version does not match your selection. Nothing was applied; reload the directory and retry.',
    'input.LOCAL_SNAPSHOT_FILE_INVALID': 'The selected file is not recognized. Select a character card JSON file exported from Tavern.',
    'input.LOCAL_SNAPSHOT_FILE_READ_FAILED': 'The file could not be read. Select it again.',
    'input.LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED': 'The character card file is too large. Reduce its content and export it again.',
    'input.LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED': 'The loaded character card content is too large. Reduce its content and export it again.',
    'input.LOCAL_SNAPSHOT_INVALID_UTF8': 'The file could not be read. Export a fresh JSON file from SillyTavern.',
    'input.LOCAL_SNAPSHOT_INVALID_JSON': 'The file format is invalid. Export the character card again from SillyTavern.',
    'input.LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED': 'Character card content is nested too deeply. Simplify it and export it again.',
    'input.LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED': 'The character card contains too much content. Remove unnecessary content and export it again.',
    'input.LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED': 'A text segment in the character card is too long. Shorten it and export the card again.',
    'input.LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED': 'The character card contains too many worldbook and regex entries. Remove unnecessary entries and export it again.',
    'input.LOCAL_SNAPSHOT_CARD_INVALID': 'The file does not match the character card format. Select a character card JSON file exported from Tavern.',
    'input.withLimit': '{message} Limit: {resource} {limit}; detected {actual}.',
    'resource.utf8-bytes': 'File bytes',
    'resource.json-depth': 'Nesting depth',
    'resource.local-entries': 'Total worldbook and regex entries',
    'resource.json-nodes': 'Content items',
    'resource.string-utf8-bytes': 'Text segment bytes',
    profileLimit: 'Too much content: {budget} reached {actual} (limit {limit}). Reduce installed extensions or content and check again.',
    'budget.releases': 'Installed extensions',
    'budget.entries': 'Content entries',
    'budget.releaseDocumentBytes': 'Installation content size',
    'budget.graphNodes': 'Extensions and components',
    'budget.graphRelationFactsPerSide': 'Dependency and conflict relations',
    'budget.packageSelections': 'Installation manifest entries',
    'budget.diffEntryItems': 'Changed entries',
  },
  zh: {
    titled: '{title}。{description}',
    presetOnlyPackage: '这个作品只包含开局预设，无需安装，请在开局创建器中选用。',
    cardInvalid: '未能导入该角色卡，请确认文件完整，或从酒馆重新导出 JSON 文件后选择。',
    snapshotExpired: '当前预览已过期，请刷新页面后重试。',
    sessionEnded: '预览已结束，请刷新页面后重试。',
    checkIncomplete: '检查没有完成，部分内容加载失败，请重试。',
    checkEngineUnavailable: '自动检查引擎未能加载，请重试；如果仍然失败，请刷新页面。',
    checkEngineFailed: '自动检查引擎运行异常，本次调整尚未应用；请重试。',
    tavernPlanRejected: 'SillyTavern 保存方案未通过检查：{reason}。{subject}SillyTavern 内容未被修改。{next}',
    'tavernPlanNext.recheck': '请重新检查以重新载入版本信息。',
    'tavernPlanNext.reread': '请重新读取当前角色；如果同一检查仍未通过，反馈问题时请复制诊断信息。',
    tavernPlanInvalid: '无法确认要修改的角色卡条目。请重新读取当前角色，并检查是否有重复或已变化的条目。',
    tavernBaselineRefreshRequired: '已应用到 Tavern，但写入后的状态未能载入；请重新读取当前角色。',
    'artifact.authorizationRequired': '登录状态已失效，本次尚未应用；请重新登录后重试。',
    'artifact.permissionDenied': '当前账号没有下载权限，本次尚未应用；请确认所用账号的访问权限，或选择可安装的内容。',
    'artifact.releaseUnavailable': '所选版本已无法下载，本次尚未应用；请重新加载目录，选择仍可安装的版本。',
    'artifact.rateLimited': '下载请求过于频繁，本次尚未应用；请稍后重试。',
    'artifact.rateLimitedWait': '下载请求过于频繁，本次尚未应用；请等待 {seconds} 秒后重试。',
    'artifact.downloadExpired': '本次下载授权已失效或被拒绝，本次尚未应用；请重新下载。若仍失败，请稍后重试或携带诊断反馈。',
    'artifact.unavailable': '安装内容暂时无法读取，本次尚未应用；请稍后重试。',
    'artifact.unavailableWait': '安装内容暂时无法读取，本次尚未应用；请等待 {seconds} 秒后重试。',
    'artifact.invalid': '安装内容校验未通过，本次尚未应用；请重新读取后重试。',
    'artifact.verification.http': '下载服务未能返回所选内容，本次尚未应用；请重新加载目录后重试。',
    'artifact.verification.response-format': '下载服务返回的内容格式不正确，本次尚未应用；请稍后重试，若仍失败请携带诊断反馈。',
    'artifact.verification.response-decode': '下载信息无法读取，本次尚未应用；请稍后重试，若仍失败请携带诊断反馈。',
    'artifact.verification.byte-length': '安装文件不完整或大小与目录记录不一致，本次尚未应用；请重新下载，若仍失败请重新加载目录。',
    'artifact.verification.digest': '安装内容与所选版本的校验记录不一致，本次尚未应用；请重新下载，若仍失败请携带诊断反馈。',
    'artifact.verification.release-mismatch': '下载信息与所选版本不一致，本次尚未应用；请重新加载目录，再选择可安装的版本。',
    'input.LOCAL_SNAPSHOT_FILE_INVALID': '无法识别所选文件，请重新选择从酒馆导出的角色卡 JSON 文件。',
    'input.LOCAL_SNAPSHOT_FILE_READ_FAILED': '文件读取未完成，请确认文件仍可访问，然后重新选择文件。',
    'input.LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED': '角色卡文件过大，请减少内容后重新导出。',
    'input.LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED': '读取到的角色卡内容过大，请减少内容后重新导出。',
    'input.LOCAL_SNAPSHOT_INVALID_UTF8': '文件编码无法读取，请使用 UTF-8 编码保存，或从酒馆重新导出 JSON 文件。',
    'input.LOCAL_SNAPSHOT_INVALID_JSON': '文件不是完整有效的 JSON，或包含重复字段。请从酒馆重新导出角色卡后选择。',
    'input.LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED': '角色卡内容嵌套过深，请简化嵌套内容后重新导出。',
    'input.LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED': '角色卡内容过多，请精简不需要的内容后重新导出。',
    'input.LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED': '角色卡中的单段文本过长，请缩短文本后重新导出。',
    'input.LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED': '角色卡中的世界书和正则条目过多，请删减不需要的条目后重新导出。',
    'input.LOCAL_SNAPSHOT_CARD_INVALID': '文件内容不符合角色卡格式，请选择从酒馆导出的角色卡 JSON 文件。',
    'input.withLimit': '{message}上限：{resource} {limit}；本次检测到 {actual}。',
    'resource.utf8-bytes': '文件字节数',
    'resource.json-depth': '嵌套层数',
    'resource.local-entries': '世界书与正则条目总数',
    'resource.json-nodes': '内容项数',
    'resource.string-utf8-bytes': '单段文本字节数',
    profileLimit: '内容过多：{budget}已达 {actual}（上限 {limit}）。请减少已安装的扩展或内容后重新检查。',
    'budget.releases': '已安装扩展数',
    'budget.entries': '内容条目数',
    'budget.releaseDocumentBytes': '安装内容大小',
    'budget.graphNodes': '扩展与组件数',
    'budget.graphRelationFactsPerSide': '依赖与冲突关系数',
    'budget.packageSelections': '安装清单条目数',
    'budget.diffEntryItems': '变更的条目数',
  },
});

type WorkshopPreviewFailureMessageKey =
  keyof typeof workshopPreviewFailureMessages.en;

/**
 * Locale-free failure copy. Producers pick a message; the UI formats it in the
 * active locale, so no producer ever emits user-facing prose.
 */
export type WorkshopPreviewUiMessage =
  | Readonly<{ kind: 'text'; key: WorkshopPreviewFailureMessageKey; params?: MessageParameters }>
  | Readonly<{ kind: 'registry'; reason: WorkshopRegistrySnapshotFailureReason | null }>
  | Readonly<{
    kind: 'input';
    reason: LocalSnapshotDecodeErrorCode;
    resourceViolation: LocalSnapshotResourceViolation | null;
  }>
  | Readonly<{ kind: 'profile-limit'; violation: LocalPreviewProfileViolationV1 }>
  | Readonly<{
    kind: 'tavern-plan-rejection';
    reason: WorkshopTavernApplyPlanFailureReasonV1;
    packageId: string | null;
    entryId: string | null;
    next: 'recheck' | 'reread';
  }>;

export function workshopPreviewTextMessage(
  key: WorkshopPreviewFailureMessageKey,
  params?: MessageParameters,
): WorkshopPreviewUiMessage {
  return Object.freeze(params ? { kind: 'text', key, params } : { kind: 'text', key });
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

function formatProfileBudgetValue(
  budget: LocalPreviewProfileViolationV1['budget'],
  value: number,
): string {
  return budget === 'releaseDocumentBytes'
    ? `${formatCount(Math.ceil(value / (1_024 * 1_024)))} MiB`
    : formatCount(value);
}

export type WorkshopPreviewRegistryFailurePresenter = (
  reason: WorkshopRegistrySnapshotFailureReason | null,
  locale: Locale,
) => Readonly<{ title: string; description: string }>;

export function presentWorkshopPreviewUiMessage(
  message: WorkshopPreviewUiMessage,
  locale: Locale,
  presentRegistryFailure: WorkshopPreviewRegistryFailurePresenter,
): string {
  const t = (key: WorkshopPreviewFailureMessageKey, params?: MessageParameters) => (
    translate(workshopPreviewFailureMessages, locale, key, params)
  );
  switch (message.kind) {
    case 'text':
      return t(message.key, message.params);
    case 'registry': {
      const { title, description } = presentRegistryFailure(message.reason, locale);
      return t('titled', { title, description });
    }
    case 'input': {
      const text = t(`input.${message.reason}`);
      const violation = message.resourceViolation;
      return violation === null ? text : t('input.withLimit', {
        message: text,
        resource: t(`resource.${violation.resource}`),
        limit: formatCount(violation.limit),
        actual: formatCount(violation.actual),
      });
    }
    case 'tavern-plan-rejection': {
      // The same reason and subject text the preflight overlay shows.
      const shared = (key: keyof typeof localPreviewMessages.en, params?: MessageParameters) => (
        translate(localPreviewMessages, locale, key, params)
      );
      const subject = message.packageId === null
        ? ''
        : message.entryId === null
          ? shared('diagnostic.detail.tavernApplyPackage', { packageId: message.packageId })
          : shared('diagnostic.detail.tavernApplyEntry', {
            packageId: message.packageId,
            entryId: message.entryId,
          });
      return t('tavernPlanRejected', {
        reason: shared(`diagnostic.detail.tavernApplyReason.${message.reason}`),
        subject,
        next: t(`tavernPlanNext.${message.next}`),
      });
    }
    case 'profile-limit': {
      const { budget, actual, limit } = message.violation;
      // A profile limit is a deterministic capacity fact: the copy names the
      // budget and the numbers, and never invites a retry that cannot succeed.
      return t('profileLimit', {
        budget: t(`budget.${budget}`),
        actual: formatProfileBudgetValue(budget, actual),
        limit: formatProfileBudgetValue(budget, limit),
      });
    }
  }
}
