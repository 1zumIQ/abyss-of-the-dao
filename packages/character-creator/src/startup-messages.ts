import { defineMessages } from '@daoyuan/i18n/core';

export const startupMessages = defineMessages({
  en: {
    vueMissing: 'The creator needs Tavern Helper with Vue 3.5+. Update Tavern Helper, then refresh or restart Tavern.',
    loadFailure: 'The creator couldn’t load. Update Tavern Helper, refresh Tavern, and reopen the creator. Nothing was submitted.',
    zodFailure: 'Tavern Helper’s API is incomplete. Update it, check the character card version, and reopen the creator.',
  },
  zh: {
    vueMissing: '创建器需要酒馆助手提供 Vue 3.5+。请更新酒馆助手后刷新或重启酒馆。',
    loadFailure: '创建器加载失败。请更新酒馆助手并刷新酒馆后重试；尚未提交开局。',
    zodFailure: '酒馆助手接口不完整。请更新后确认角色卡版本，再重新打开创建器。',
  },
});
