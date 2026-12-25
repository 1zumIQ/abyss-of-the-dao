'use client';

import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    defaultShareMessage: 'This person has nothing to say, meow~',
    share: "Share",
    characterLoreExcerpt: "{p0} lore excerpt",
    shareLinkCopied: "Link copied",
    shareCreationFailedRetry: "Couldn’t create link. Try again later.",
    shareLinkCopyFailed: "Link created but not copied. Select it below to copy.",
    shareLink: "Share link",
    shareCharacter: "Share {p0}",
    closeShareDialog: "Close",
    selectedLoreExcerpt: "Selected lore excerpt",
    optionalShareMessage: "Message (optional)…",
    shareToDiscord: "Copy share link",
    viewShareComment: "View message",
    sharedMessage: "Shared message",
  },
  zh: {
    defaultShareMessage: '这个人什么都没有说喵~',
    share: "分享",
    characterLoreExcerpt: "{p0} 的设定片段",
    shareLinkCopied: "链接已复制",
    shareCreationFailedRetry: "链接生成失败，请稍后再试。",
    shareLinkCopyFailed: "链接已生成但未复制，请选择下方链接复制。",
    shareLink: "分享链接",
    shareCharacter: "分享 {p0}",
    closeShareDialog: "关闭",
    selectedLoreExcerpt: "选中的设定片段",
    optionalShareMessage: "留言（可选）…",
    shareToDiscord: "复制分享链接",
    viewShareComment: "查看留言",
    sharedMessage: "分享留言",
  },
});
