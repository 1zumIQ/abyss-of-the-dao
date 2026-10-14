import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    defaultShareMessage: "This person has nothing to say, meow~",
    share: "Share",
    characterLoreExcerpt: "{p0} character lore excerpt",
    shareLinkCopied: "Link copied to clipboard",
    shareCreationFailedRetry: "Failed to create share link. Try again later.",
    shareCharacter: "Share {p0}",
    closeShareDialog: "Close share dialog",
    selectedLoreExcerpt: "Selected lore excerpt",
    optionalShareMessage: "Add a custom message (optional)…",
    shareToDiscord: "Share to Discord and copy link",
    viewShareComment: "View share comment",
  },
  zh: {
    defaultShareMessage: "这个人什么都没有说喵~",
    share: "分享",
    characterLoreExcerpt: "{p0} 的角色设定片段",
    shareLinkCopied: "已经复制链接到剪切板",
    shareCreationFailedRetry: "分享链接生成失败，请稍后再试",
    shareCharacter: "分享 {p0}",
    closeShareDialog: "关闭分享弹窗",
    selectedLoreExcerpt: "选中的设定片段",
    optionalShareMessage: "填写自定义消息（可选）...",
    shareToDiscord: "分享到 Discord 并复制链接",
    viewShareComment: "查看分享评论",
  },
});
