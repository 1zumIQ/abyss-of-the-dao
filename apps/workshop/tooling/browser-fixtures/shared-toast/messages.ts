import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    heading: 'Shared toast preview',
    lead: 'Workshop notifications use the shared toast provider and application styles.',
    language: 'Language', english: 'English', chinese: '中文',
    showDirectory: 'Show directory failure', showDismissal: 'Show notification dismissal',
    show_info: 'Show info', show_success: 'Show success', show_warning: 'Show warning', show_error: 'Show error',
    showStack: 'Show stack', outside: 'Focus outside notifications',
    info: 'Info notification', success: 'Success notification', warning: 'Warning notification', error: 'Error notification',
    changes: 'Your changes are available in Workshop.',
    directoryFailed: 'Directory connection failed',
    directoryDescription: 'Check your connection and try again. Installation adjustments paused.',
    retryDirectory: 'Retry public directory', directoryRestored: 'Directory connection restored.',
    dismissed: 'Notification dismissed.', undo: 'Undo', restored: 'Notification restored.',
  },
  zh: {
    heading: 'Toast 预览',
    lead: '预览 Workshop 共用的提示组件及应用样式。',
    language: '语言', english: 'English', chinese: '中文',
    showDirectory: '显示目录连接失败', showDismissal: '显示隐藏通知提示',
    show_info: '显示信息提示', show_success: '显示成功提示', show_warning: '显示警告提示', show_error: '显示错误提示',
    showStack: '显示堆叠效果', outside: '将焦点移出通知',
    info: '信息提示', success: '成功提示', warning: '警告提示', error: '错误提示',
    changes: '你的修改已在 Workshop 中生效。',
    directoryFailed: '目录连接失败',
    directoryDescription: '请检查网络连接后重试。安装调整已暂停。',
    retryDirectory: '重试公共目录', directoryRestored: '目录连接已恢复。',
    dismissed: '已隐藏通知。', undo: '撤销', restored: '已恢复通知。',
  },
});
