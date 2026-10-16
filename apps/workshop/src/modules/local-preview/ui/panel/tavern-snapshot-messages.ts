import { defineMessages } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

/** Messages for the lazily loaded Tavern snapshot picker. */
export const tavernSnapshotMessages = defineMessages({
  en: {
    ...localPreviewMessages.en,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}; confirm to apply these adjustments",
    'diff.summary.none': 'No pending adjustments',
    'diff.summary.counts': '{adjustments} adjustments in total, affecting {entries} entries',
    writing_to_sillytavern_keep_tavern_open: "Saving changes; keep SillyTavern open",
    verifying_sillytavern_write_results: "Checking saved changes",
    rechecking_local_state: "Checking current settings",
    reading: "Reading",
    read_again: "Read again",
    read_current_character: "Read current character",
    connecting: "Connecting",
    session_expired: "Session expired",
    verifying: "Verifying",
    apply_to_sillytavern: "Save to SillyTavern",
    apply: "Save",
    applying_to_sillytavern: "Saving to SillyTavern",
    confirm_apply_to_sillytavern: "Confirm save to SillyTavern",
    applying: "Saving",
    confirm_apply: "Confirm save",
    cancel_apply: "Cancel save"
  },
  zh: {
    ...localPreviewMessages.zh,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}；确认后将应用这些调整",
    'diff.summary.none': '当前没有准备中的调整',
    'diff.summary.counts': '共 {adjustments} 项调整，其中 {entries} 个条目发生变化',
    writing_to_sillytavern_keep_tavern_open: "正在保存调整，请保持 SillyTavern 开启",
    verifying_sillytavern_write_results: "正在确认调整结果",
    rechecking_local_state: "正在检查当前设置",
    reading: "读取中",
    read_again: "重新读取",
    read_current_character: "读取当前角色",
    connecting: "连接中",
    session_expired: "会话已失效",
    verifying: "验证中",
    apply_to_sillytavern: "保存到 SillyTavern",
    apply: "保存",
    applying_to_sillytavern: "正在保存到 SillyTavern",
    confirm_apply_to_sillytavern: "确认保存到 SillyTavern",
    applying: "保存中",
    confirm_apply: "确认保存",
    cancel_apply: "取消保存"
  },
});
