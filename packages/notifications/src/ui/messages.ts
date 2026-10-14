import { defineMessages } from '@daoyuan/i18n/core';

export const notificationMessages = defineMessages({
  en: {
    notifications: 'Notifications',
    unreadNotifications: 'Notifications, {count} unread',
    loading: 'Loading notifications',
    empty: 'No notifications yet.',
    retry: 'Try again',
    refresh: 'Refresh',
    loadMore: 'Load more',
    back: 'Back to notifications',
    global: 'Site-wide',
    personal: 'Personal',
    unread: 'Unread',
    read: 'Read',
    active: 'Voting open',
    ended: 'Voting ended',
    participation: 'Participated in {count}/{total} polls',
    closes: 'Closes {date}',
    single: 'Choose one option',
    multiple: 'Choose one or more options',
    submit: 'Submit vote',
    replace: 'Update vote',
    submitting: 'Submitting vote',
    voted: 'Vote submitted.',
    votes: '{count} votes',
    rank: 'Rank {rank}',
    voters: '{count} participants',
    noVotes: 'No votes yet.',
    result: 'Results',
    reviewRequired: 'The poll has been updated.',
    expired: 'Voting has ended.',
    readFailed: 'Read error.',
    unavailable: 'Something went wrong. Try again.',
    forbidden: 'You cannot access this notification.',
    notFound: 'This notification could not be found.',
    invalidSelection: 'Invalid selection.',
  },
  zh: {
    notifications: '通知',
    unreadNotifications: '通知，{count} 条未读',
    loading: '正在加载通知',
    empty: '暂无通知。',
    retry: '重试',
    refresh: '刷新',
    loadMore: '加载更多',
    back: '返回通知列表',
    global: '全站',
    personal: '个人',
    unread: '未读',
    read: '已读',
    active: '投票进行中',
    ended: '投票已结束',
    participation: '已参与 {count}/{total} 场投票',
    closes: '截止时间：{date}',
    single: '请选择一个选项',
    multiple: '请选择一个或多个选项',
    submit: '提交投票',
    replace: '修改投票',
    submitting: '正在提交投票',
    voted: '已投票。',
    votes: '{count} 票',
    rank: '第 {rank} 名',
    voters: '{count} 人参与',
    noVotes: '暂无人投票。',
    result: '结果',
    reviewRequired: '投票内容已更新。',
    expired: '投票已结束。',
    readFailed: '读取错误。',
    unavailable: '操作失败，请重试。',
    forbidden: '你无法查看此通知。',
    notFound: '未找到此通知。',
    invalidSelection: '所选选项无效。',
  },
});

export function notificationErrorMessage(code: string | undefined) {
  switch (code) {
    case 'FORBIDDEN': return 'forbidden';
    case 'NOT_FOUND': return 'notFound';
    case 'CONTENT_REVISION_CONFLICT': return 'reviewRequired';
    case 'POLL_CLOSED': return 'expired';
    case 'INVALID_SELECTION': return 'invalidSelection';
    default: return 'unavailable';
  }
}
