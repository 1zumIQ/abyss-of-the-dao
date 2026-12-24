'use client';

import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    signInTitle: 'Sign in to Workshop',
    signInDescription: 'Sign in with Discord to verify access.',
    deniedTitle: 'Workshop unavailable for this account',
    deniedDescription: 'Check that you’re using the intended Discord account.',
    accountDeniedDescription: 'This account has no access. Switch accounts.',
    switchAccount: 'Switch account',
    unavailableTitle: 'Workshop unavailable',
    unavailableDescription: 'Can’t check access right now. Try again later.',
    signIn: 'Sign in with Discord',
    retry: 'Try again',
    home: 'Home',
    openingSignInTitle: 'Sign in to browse opening presets',
    entrySignInTitle: 'Sign in to view entries',
    openingSignInDescription: 'Sign in with Discord. Your opening content is kept.',
    entrySignInDescription: 'Sign in here to continue.',
  },
  zh: {
    signInTitle: '登录工坊',
    signInDescription: '使用 Discord 登录验证访问权限。',
    deniedTitle: '工坊暂不对此账户开放',
    deniedDescription: '请检查当前登录的 Discord 账户。',
    accountDeniedDescription: '此账户无访问权限，请切换账户。',
    switchAccount: '切换账户',
    unavailableTitle: '工坊暂不可用',
    unavailableDescription: '暂时无法确认访问权限，请稍后重试。',
    signIn: '使用 Discord 登录',
    retry: '重试',
    home: '首页',
    openingSignInTitle: '登录后浏览开局预设',
    entrySignInTitle: '登录后查看条目',
    openingSignInDescription: '使用 Discord 登录，已填写的开局内容会保留。',
    entrySignInDescription: '在此窗口登录后继续。',
  },
});
