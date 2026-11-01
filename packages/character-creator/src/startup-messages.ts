import { defineMessages } from '@daoyuan/i18n/core';

export const startupMessages = defineMessages({
  en: {
    vueMissing: 'The character creator requires Vue 3.5 or newer from Tavern Helper. Update Tavern Helper and verify that its bundled libraries have loaded.',
    zodMissing: 'The character creator requires Zod 4 from Tavern Helper. Update Tavern Helper and verify that its bundled libraries have loaded.',
    loadFailure: 'The creator could not load. Check your Tavern Helper version and reopen it. No opening was submitted to this chat.',
    zodFailure: 'Tavern Helper provided an incomplete API. Update it, verify the character card version, and reopen the creator.',
  },
  zh: {
    vueMissing: '创建器需要 Tavern Helper 提供 Vue 3.5 或更高版本。请更新 Tavern Helper，并确认其内置库已加载。',
    zodMissing: '创建器需要 Tavern Helper 提供 Zod 4。请更新 Tavern Helper，并确认其内置库已加载。',
    loadFailure: '创建器无法加载。请检查 Tavern Helper 版本并重新打开。此次没有向聊天提交开局。',
    zodFailure: 'Tavern Helper 提供的接口不完整。请更新 Tavern Helper，确认角色卡版本后重新打开创建器。',
  },
});
