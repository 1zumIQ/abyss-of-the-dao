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
    presetOnlyPackage: 'Select these presets in the opening creator; no installation is needed.',
    originalUnavailable: 'The original of this entry could not be read and verified, so nothing was changed. Check your connection and restore it again.',
    cardInvalid: 'Import failed. Re-export the card as JSON from SillyTavern.',
    snapshotExpired: 'Preview expired. Refresh and retry.',
    sessionEnded: 'Preview ended. Refresh and retry.',
    checkIncomplete: 'Checks incomplete; some content failed to load. Retry.',
    checkEngineUnavailable: 'Checks could not start. Retry or refresh.',
    checkEngineFailed: 'Checks failed; nothing was applied. Retry.',
    browserUnsupported: 'This browser lacks features preview needs: {capabilities}. Update it or switch browsers.',
    tavernPlanRejected: 'Save plan rejected: {reason}.{subject} Tavern wasn’t modified. {next}',
    'tavernPlanNext.recheck': 'Check again to reload version info.',
    'tavernPlanNext.reread': 'Read the character again; if this persists, copy failure details when reporting.',
    tavernPlanInvalid: 'Some entries couldn’t be identified. Read the character again and check for duplicate or changed entries.',
    tavernBaselineRefreshRequired: 'Saved, but the new state couldn’t be loaded. Read the character again.',
    'artifact.authorizationRequired': 'Session expired; nothing saved. Sign in again and retry.',
    'artifact.permissionDenied': 'No permission to download; nothing saved. Check your account access or pick another item.',
    'artifact.releaseUnavailable': 'Version unavailable; nothing saved. Refresh the directory and choose another.',
    'artifact.rateLimited': 'Too many downloads; nothing saved. Retry later.',
    'artifact.rateLimitedWait': 'Too many downloads; nothing saved. Retry in {seconds} seconds.',
    'artifact.downloadExpired': 'Download link expired; nothing saved. Download again; copy failure details if this persists.',
    'artifact.unavailable': 'Installation content unavailable; nothing saved. Retry later.',
    'artifact.unavailableWait': 'Installation content unavailable; nothing saved. Retry in {seconds} seconds.',
    'artifact.invalid': 'Installation content failed verification; nothing saved. Reload and retry.',
    'artifact.verification.http': 'Download failed; nothing saved. Refresh the directory and retry.',
    'artifact.verification.response-format': 'Download unreadable; nothing saved. Retry later, or copy failure details if this persists.',
    'artifact.verification.response-decode': 'Download info couldn’t be read; nothing saved. Retry later, or copy failure details if this persists.',
    'artifact.verification.byte-length': 'Download incomplete; nothing saved. Download again, or refresh the directory if this persists.',
    'artifact.verification.digest': 'Download unverified; nothing saved. Download again, or copy failure details if this persists.',
    'artifact.verification.release-mismatch': 'Downloaded version doesn’t match your selection; nothing saved. Refresh the directory and retry.',
    'input.LOCAL_SNAPSHOT_FILE_INVALID': 'Unrecognized file. Select a card JSON exported from Tavern.',
    'input.LOCAL_SNAPSHOT_FILE_READ_FAILED': 'Could not read the file. Select it again.',
    'input.LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED': 'Card file too large. Reduce content and re-export.',
    'input.LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED': 'Card content too large. Reduce it and re-export.',
    'input.LOCAL_SNAPSHOT_INVALID_UTF8': 'Unreadable encoding. Save as UTF-8 or re-export JSON from SillyTavern.',
    'input.LOCAL_SNAPSHOT_INVALID_JSON': 'Invalid JSON or duplicate fields. Re-export the card from SillyTavern.',
    'input.LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED': 'Card nested too deeply. Simplify and re-export.',
    'input.LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED': 'Card has too much content. Trim it and re-export.',
    'input.LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED': 'A card text segment is too long. Shorten it and re-export.',
    'input.LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED': 'Too many worldbook and regex entries. Remove some and re-export.',
    'input.LOCAL_SNAPSHOT_CARD_INVALID': 'Not a character card. Select a card JSON exported from Tavern.',
    'input.withLimit': '{message} Limit: {resource} {limit}; found {actual}.',
    'resource.utf8-bytes': 'File bytes',
    'resource.json-depth': 'Nesting depth',
    'resource.local-entries': 'Total worldbook and regex entries',
    'resource.json-nodes': 'Content items',
    'resource.string-utf8-bytes': 'Text segment bytes',
    profileLimit: 'Too much content: {budget} is {actual} (limit {limit}). Reduce extensions or content and check again.',
    'budget.releases': 'Installed extensions',
    'budget.entries': 'Content entries',
    'budget.releaseDocumentBytes': 'Installation content size',
    'budget.graphNodes': 'Core and extensions',
    'budget.graphRelationFactsPerSide': 'Dependency and conflict relations',
    'budget.packageSelections': 'Installation manifest entries',
    'budget.diffEntryItems': 'Changed entries',
  },
  zh: {
    titled: '{title}。{description}',
    presetOnlyPackage: '仅含开局预设，无需安装，请在开局创建器中选用。',
    originalUnavailable: '无法读取并验证该条目的原版内容，未作任何改动。请检查网络后重新还原。',
    cardInvalid: '导入失败，请从酒馆重新导出角色卡 JSON。',
    snapshotExpired: '预览已过期，请刷新后重试。',
    sessionEnded: '预览已结束，请刷新后重试。',
    checkIncomplete: '检查未完成，部分内容加载失败，请重试。',
    checkEngineUnavailable: '检查无法启动，请重试或刷新页面。',
    checkEngineFailed: '检查失败，调整未应用，请重试。',
    browserUnsupported: '当前浏览器缺少预览所需功能：{capabilities}。请更新或换用其他浏览器。',
    tavernPlanRejected: '保存方案未通过检查：{reason}。{subject}酒馆未被修改。{next}',
    'tavernPlanNext.recheck': '请重新检查以加载版本信息。',
    'tavernPlanNext.reread': '请重新读取当前角色；仍未通过时，请复制失败详情反馈。',
    tavernPlanInvalid: '无法确认要修改的条目，请重新读取角色并检查重复或已变化的条目。',
    tavernBaselineRefreshRequired: '已保存，但未能加载新状态，请重新读取角色。',
    'artifact.authorizationRequired': '登录已失效，未保存；请重新登录后重试。',
    'artifact.permissionDenied': '无下载权限，未保存；请确认账户权限或选择其他内容。',
    'artifact.releaseUnavailable': '所选版本已无法下载，未保存；请刷新目录并选择其他版本。',
    'artifact.rateLimited': '下载过于频繁，未保存；请稍后重试。',
    'artifact.rateLimitedWait': '下载过于频繁，未保存；请 {seconds} 秒后重试。',
    'artifact.downloadExpired': '下载授权已失效，未保存；请重新下载，仍失败请复制失败详情反馈。',
    'artifact.unavailable': '安装内容暂时无法读取，未保存；请稍后重试。',
    'artifact.unavailableWait': '安装内容暂时无法读取，未保存；请 {seconds} 秒后重试。',
    'artifact.invalid': '安装内容校验未通过，未保存；请重新加载后重试。',
    'artifact.verification.http': '下载失败，未保存；请刷新目录后重试。',
    'artifact.verification.response-format': '下载内容格式不正确，未保存；请稍后重试，仍失败请复制失败详情反馈。',
    'artifact.verification.response-decode': '下载信息读取失败，未保存；请稍后重试，仍失败请复制失败详情反馈。',
    'artifact.verification.byte-length': '安装文件不完整，未保存；请重新下载，仍失败请刷新目录。',
    'artifact.verification.digest': '安装内容校验不一致，未保存；请重新下载，仍失败请复制失败详情反馈。',
    'artifact.verification.release-mismatch': '下载的版本与所选不一致，未保存；请刷新目录后重试。',
    'input.LOCAL_SNAPSHOT_FILE_INVALID': '无法识别文件，请选择从酒馆导出的角色卡 JSON。',
    'input.LOCAL_SNAPSHOT_FILE_READ_FAILED': '文件读取失败，请重新选择。',
    'input.LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED': '角色卡文件过大，请减少内容后重新导出。',
    'input.LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED': '角色卡内容过大，请减少内容后重新导出。',
    'input.LOCAL_SNAPSHOT_INVALID_UTF8': '文件编码无法读取，请用 UTF-8 保存或从酒馆重新导出。',
    'input.LOCAL_SNAPSHOT_INVALID_JSON': '文件不是有效的 JSON 或含重复字段，请从酒馆重新导出角色卡。',
    'input.LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED': '角色卡嵌套过深，请简化后重新导出。',
    'input.LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED': '角色卡内容过多，请精简后重新导出。',
    'input.LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED': '角色卡中单段文本过长，请缩短后重新导出。',
    'input.LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED': '世界书和正则条目过多，请删减后重新导出。',
    'input.LOCAL_SNAPSHOT_CARD_INVALID': '文件不是角色卡格式，请选择从酒馆导出的角色卡 JSON。',
    'input.withLimit': '{message}上限：{resource} {limit}；检测到 {actual}。',
    'resource.utf8-bytes': '文件字节数',
    'resource.json-depth': '嵌套层数',
    'resource.local-entries': '世界书与正则条目总数',
    'resource.json-nodes': '内容项数',
    'resource.string-utf8-bytes': '单段文本字节数',
    profileLimit: '内容过多：{budget}已达 {actual}（上限 {limit}）。请减少扩展或内容后重新检查。',
    'budget.releases': '已安装扩展数',
    'budget.entries': '内容条目数',
    'budget.releaseDocumentBytes': '安装内容大小',
    'budget.graphNodes': '核心与扩展数',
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
          ? shared('diagnostic.detail.tavernApplyPackage', { package: message.packageId })
          : shared('diagnostic.detail.tavernApplyEntry', {
            package: message.packageId,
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
