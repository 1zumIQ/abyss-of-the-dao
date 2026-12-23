import type { ApplauseNotice } from './client-store-contract';
import { defineMessages, selectMessage } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    dailyApplauseExhausted: "Daily applause used up. Come back tomorrow.",
    characterDailyApplauseExhausted: "This character’s daily applause is used up. Come back tomorrow.",
    weeklyRankingsFailed: "Couldn’t load weekly rankings. Try again later.",
    rankingsFailed: "Couldn’t load rankings. Try again later.",
    applauseFailed: "Applause failed. Try again.",
    applauseUnconfirmed: "Applause unconfirmed. Check the count before retrying.",
    applauseWait: "Too many requests. Try again in {seconds} s.",
    applauseTooFast: "Too many requests. Wait a moment and try again.",
    weeklyApplauseTotal: "{p0} applause this week",
    applausePendingConfirmation: "{p0} applause this session; confirming weekly total",
    applauseCountUnavailable: "Applause count unavailable",
    loadingApplauseCount: "Loading applause count",
    accountQuotaExhausted: "Daily account quota used up",
    accountQuotaRemaining: "{p0} left for your account today",
    characterQuotaExhausted: "Daily character quota used up",
    characterQuotaRemaining: "{p0} left for this character today",
    loading: "Loading",
  },
  zh: {
    dailyApplauseExhausted: "今日点赞额度已用尽，明天可继续点赞。",
    characterDailyApplauseExhausted: "该人物今日点赞额度已用尽，明天可继续点赞。",
    weeklyRankingsFailed: "周榜加载失败，请稍后再试。",
    rankingsFailed: "排行榜加载失败，请稍后再试。",
    applauseFailed: "点赞失败，请重试。",
    applauseUnconfirmed: "点赞结果尚未确认，请先核对赞数。",
    applauseWait: "操作过快，请在 {seconds} 秒后重试。",
    applauseTooFast: "操作过快，请稍后再试。",
    weeklyApplauseTotal: "本周共 {p0} 次点赞",
    applausePendingConfirmation: "本次 {p0} 次，正在确认本周总数",
    applauseCountUnavailable: "点赞数暂不可用",
    loadingApplauseCount: "点赞数加载中",
    accountQuotaExhausted: "账户今日额度已用尽",
    accountQuotaRemaining: "账户今日剩余 {p0} 次",
    characterQuotaExhausted: "人物今日额度已用尽",
    characterQuotaRemaining: "人物今日剩余 {p0} 次",
    loading: "加载中",
  },
});

export function applauseNoticeText({ messageKey, retryAfterSeconds }: Omit<ApplauseNotice, 'id'>) {
  return messageKey === 'applauseTooFast' && retryAfterSeconds
    ? selectMessage(messages, 'applauseWait', { seconds: retryAfterSeconds })
    : selectMessage(messages, messageKey);
}
