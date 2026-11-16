import { defineMessages } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

/** Messages for the lazily loaded Tavern snapshot picker. */
export const tavernSnapshotMessages = defineMessages({
  en: {
    ...localPreviewMessages.en,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}; confirm to apply",
    'diff.summary.none': 'No changes',
    'diff.summary.counts': '{adjustments} adjustments, {entries} entries',
    writing_to_sillytavern_keep_tavern_open: "Saving; keep SillyTavern open",
    copy_failure_details: "Copy failure details",
    verifying_sillytavern_write_results: "Verifying",
    rechecking_local_state: "Rechecking",
    reading: "Reading",
    read_again: "Read again",
    read_current_character: "Read character",
    connecting: "Connecting",
    session_expired: "Session expired",
    verifying: "Verifying",
    apply_to_sillytavern: "Save",
    apply: "Save",
    applying_to_sillytavern: "Saving",
    confirm_apply_to_sillytavern: "Confirm save",
    applying: "Saving",
    confirm_apply: "Confirm",
    cancel_apply: "Cancel",
    busy_label: "{label}…"
  },
  zh: {
    ...localPreviewMessages.zh,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}；确认后应用",
    'diff.summary.none': '没有调整',
    'diff.summary.counts': '{adjustments} 项调整，{entries} 个条目',
    writing_to_sillytavern_keep_tavern_open: "保存中，请保持 SillyTavern 开启",
    copy_failure_details: "复制失败详情",
    verifying_sillytavern_write_results: "核对中",
    rechecking_local_state: "重新检查中",
    reading: "读取中",
    read_again: "重新读取",
    read_current_character: "读取角色",
    connecting: "连接中",
    session_expired: "会话已失效",
    verifying: "验证中",
    apply_to_sillytavern: "保存",
    apply: "保存",
    applying_to_sillytavern: "保存中",
    confirm_apply_to_sillytavern: "确认保存",
    applying: "保存中",
    confirm_apply: "确认",
    cancel_apply: "取消",
    busy_label: "{label}…"
  },
});
