import { defineMessages } from '@daoyuan/i18n/core';

export const startupMessages = defineMessages({
  en: {
    vueMissing: 'The creator needs Tavern Helper with Vue 3.5+. Update Tavern Helper, then refresh or restart Tavern.',
    loadFailure: 'The creator couldn’t load. Update Tavern Helper, refresh Tavern, and reopen the creator. Nothing was submitted.',
    zodFailure: 'The creator couldn’t read the startup data. Check the character card version and reopen the creator.',
  },
  zh: {
    vueMissing: '创建器需要酒馆助手提供 Vue 3.5+。请更新酒馆助手后刷新或重启酒馆。',
    loadFailure: '创建器加载失败。请更新酒馆助手并刷新酒馆后重试；尚未提交开局。',
    zodFailure: '创建器无法读取启动数据。请检查角色卡版本后重新打开。',
  },
});
