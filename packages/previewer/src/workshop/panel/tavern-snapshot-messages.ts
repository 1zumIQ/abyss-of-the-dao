'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

/** Messages for the lazily loaded Tavern snapshot picker. */
export const tavernSnapshotMessages = defineMessages({
  en: {
    ...localPreviewMessages.en,
    'prepared.summary': '{changes}. Confirm to save.',
    review_changes: 'Review changes',
    'diff.summary.none': 'No changed items',
    'diff.summary.counts': 'Changed items: {adjustments}, entries: {entries}',
    writing_to_sillytavern_keep_tavern_open: "Saving; keep Tavern open",
    copy_failure_details: "Copy diagnostics",
    verifying_sillytavern_write_results: "Verifying",
    rechecking_local_state: "Rechecking",
    reading: "Reading",
    read_again: "Read again",
    read_current_character: "Read character",
    connecting: "Connecting",
    session_expired: "Session expired",
    connection_failed: "Connection failed",
    connection_failed_reopen: "The Tavern connection failed. Close Workshop, then open it from Tavern again.",
    verifying: "Verifying",
    apply_to_sillytavern: "Save",
    apply: "Save",
    applying_to_sillytavern: "Saving",
    confirm_apply_to_sillytavern: "Confirm save",
    applying: "Saving",
    confirm_apply: "Confirm save",
    cancel_apply: "Cancel",
    busy_label: "{label}…"
  },
  zh: {
    ...localPreviewMessages.zh,
    'prepared.summary': '{changes}。确认后保存。',
    review_changes: '查看改动',
    'diff.summary.none': '没有改动',
    'diff.summary.counts': '改动 {adjustments} 项，{entries} 个条目',
    writing_to_sillytavern_keep_tavern_open: "保存中，请保持酒馆开启",
    copy_failure_details: "复制诊断信息",
    verifying_sillytavern_write_results: "核对中",
    rechecking_local_state: "重新检查中",
    reading: "读取中",
    read_again: "重新读取",
    read_current_character: "读取角色",
    connecting: "连接中",
    session_expired: "会话已失效",
    connection_failed: "连接失败",
    connection_failed_reopen: "与酒馆的连接失败。请关闭工坊，再从酒馆重新打开。",
    verifying: "核对中",
    apply_to_sillytavern: "保存",
    apply: "保存",
    applying_to_sillytavern: "保存中",
    confirm_apply_to_sillytavern: "确认保存",
    applying: "保存中",
    confirm_apply: "确认保存",
    cancel_apply: "取消",
    busy_label: "{label}…"
  },
});
