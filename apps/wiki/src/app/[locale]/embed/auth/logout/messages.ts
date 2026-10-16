import { defineMessages } from '@daoyuan/i18n/core';

export const logoutMessages = defineMessages({
  en: {
    signingOut: 'Signing out…',
    sessionCleared: 'Signed out',
    signOutFailed: 'Sign-out failed. Retry',
    signOut: 'Sign out of this account',
  },
  zh: {
    signingOut: '正在退出…',
    sessionCleared: '已退出登录',
    signOutFailed: '退出失败，点击重试',
    signOut: '退出当前账号',
  },
});
