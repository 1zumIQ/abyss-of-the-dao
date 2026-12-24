import 'server-only';

import { defineMessages } from '@daoyuan/i18n/core';

export const callbackMessages = defineMessages({
  en: {
    connected: 'Discord connected',
    cancelled: 'Sign-in cancelled',
    failed: 'Sign-in failed',
    cancelledReturn: 'Sign-in cancelled. Return to the original page and try again.',
    connectedReturn: 'Return to the original page to continue. You can close this page.',
    failedLater: 'Sign-in failed. Return to the original page and try again later.',
    returning: 'Returning…',
    startFailed: 'Couldn’t start Discord sign-in',
    unavailable: 'Sign-in unavailable. Return to the original page and try again later.',
    invalidRequest: 'Return to the original page and sign in again.',
    unverifiedState: 'Couldn’t verify sign-in: it may have expired, or this browser lost its sign-in data. Return to the original page and sign in again.',
    unconfirmed: 'Couldn’t confirm sign-in',
    unconfirmedReturn: 'Discord authorized sign-in, but this page couldn’t confirm receipt. Return to the original page and retry if not signed in.',
    returnAction: 'Return',
    language: 'Language',
    english: 'English',
    chinese: '中文',
  },
  zh: {
    connected: 'Discord 已连接',
    cancelled: '已取消登录',
    failed: '登录失败',
    cancelledReturn: '已取消登录，请返回原页面重试。',
    connectedReturn: '请返回原页面继续，此页可关闭。',
    failedLater: '登录失败，请返回原页面稍后重试。',
    returning: '正在返回…',
    startFailed: '无法开始 Discord 登录',
    unavailable: '暂时无法登录，请返回原页面稍后重试。',
    invalidRequest: '请返回原页面重新开始登录。',
    unverifiedState: '无法验证本次登录，可能已过期或浏览器未保留登录信息。请返回原页面重新登录。',
    unconfirmed: '无法确认登录结果',
    unconfirmedReturn: 'Discord 已授权，但无法确认原页面是否已收到登录结果。请返回原页面查看，如未登录请重试。',
    returnAction: '返回',
    language: '语言',
    english: 'English',
    chinese: '中文',
  },
});
