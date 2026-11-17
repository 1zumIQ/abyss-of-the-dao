import { defineMessages } from '@daoyuan/i18n/core';

export const startupMessages = defineMessages({
  en: {
    vueMissing: 'The creator needs Vue 3.5+ from Tavern Helper. Update Tavern Helper and check that its bundled libraries loaded.',
    zodMissing: 'The creator needs Zod 4 from Tavern Helper. Update Tavern Helper and check that its bundled libraries loaded.',
    loadFailure: 'The creator couldn’t load. Check your Tavern Helper version and reopen it. No opening was submitted.',
    zodFailure: 'Tavern Helper’s API is incomplete. Update it, check the character card version, and reopen the creator.',
  },
  zh: {
    vueMissing: '创建器需要 Tavern Helper 提供 Vue 3.5 及以上版本。请更新 Tavern Helper 并确认内置库已加载。',
    zodMissing: '创建器需要 Tavern Helper 提供 Zod 4。请更新 Tavern Helper 并确认内置库已加载。',
    loadFailure: '创建器无法加载。请检查 Tavern Helper 版本后重新打开。未向此聊天提交开局。',
    zodFailure: 'Tavern Helper 接口不完整。请更新后确认角色卡版本，再重新打开创建器。',
  },
});
