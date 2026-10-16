import { defineMessages } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

/** Messages for the lazily loaded Tavern snapshot picker. */
export const tavernSnapshotMessages = defineMessages({
  en: {
    ...localPreviewMessages.en,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}; confirm to apply these adjustments",
    'diff.summary.none': 'No pending adjustments',
    'diff.summary.counts': '{adjustments} adjustments in total, affecting {entries} entries',
    writing_to_sillytavern_keep_tavern_open: "Applying changes; keep SillyTavern open",
    verifying_sillytavern_write_results: "Checking applied changes",
    rechecking_local_state: "Checking current settings",
    sillytavern_apply_status: "SillyTavern apply status",
    dismiss_apply_notice: "Dismiss apply notice",
    reading: "Reading",
    read_again: "Read again",
    read_current_character: "Read current character",
    connecting: "Connecting",
    session_expired: "Session expired",
    verifying: "Verifying",
    apply_to_sillytavern: "Apply to SillyTavern",
    apply: "Apply",
    applying_to_sillytavern: "Applying to SillyTavern",
    confirm_apply_to_sillytavern: "Confirm apply to SillyTavern",
    applying: "Applying",
    confirm_apply: "Confirm apply",
    cancel_apply: "Cancel apply"
  },
  zh: {
    ...localPreviewMessages.zh,
    value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen: "{value1}；确认后将应用这些调整",
    'diff.summary.none': '当前没有准备中的调整',
    'diff.summary.counts': '共 {adjustments} 项调整，其中 {entries} 个条目发生变化',
    writing_to_sillytavern_keep_tavern_open: "正在应用调整，请保持 SillyTavern 开启",
    verifying_sillytavern_write_results: "正在确认调整结果",
    rechecking_local_state: "正在检查当前设置",
    sillytavern_apply_status: "SillyTavern 应用状态",
    dismiss_apply_notice: "关闭应用提示",
    reading: "读取中",
    read_again: "重新读取",
    read_current_character: "读取当前角色",
    connecting: "连接中",
    session_expired: "会话已失效",
    verifying: "验证中",
    apply_to_sillytavern: "应用到 SillyTavern",
    apply: "应用",
    applying_to_sillytavern: "正在应用到 SillyTavern",
    confirm_apply_to_sillytavern: "确认应用到 SillyTavern",
    applying: "应用中",
    confirm_apply: "确认应用",
    cancel_apply: "取消应用"
  },
});
