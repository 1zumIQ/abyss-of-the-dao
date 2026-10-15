import { afterEach, describe, expect, it } from 'vitest';
import { creatorLocale, localizeCreatorStatus } from './i18n';

afterEach(() => { creatorLocale.value = 'en'; });

describe('character creator status messages', () => {
  it.each(['en', 'zh'] as const)('shows a localized recovery action for dynamic conflicts in %s', (locale) => {
    creatorLocale.value = locale;
    const cases = [
      ['Cannot confirm that this chat has not started. Preserve the current save and create a new chat. Changed fields: /message/mes.', 'new chat', '新建聊天'],
      ['The chat changed while preparing the opening. This opening was stopped. Changed fields: /target. Check the current chat and retry.', 'try again', '重试'],
      ['The target chat message was changed externally. Preserve the current record and investigate. Changed fields: /message/swipes/0.', 'check the chat', '检查聊天'],
      ['The saved result still needs confirmation. Changed fields: /message/extra/ownership. Opening settings are preserved. Continue submitting the same first turn.', 'Continue opening', '继续开局'],
      ['The initial message cannot be replaced safely. The opening was stopped. Changed fields: /message/mes. Check the chat and retry.', 'Check the chat', '检查聊天'],
      ['The original chat message changed. Continue verifying the same opening; the target worldbook cannot change. Changed fields: /target.', 'Continue opening', '继续开局'],
    ];
    for (const [diagnostic, englishAction, chineseAction] of cases) {
      const message = localizeCreatorStatus(diagnostic);
      expect(message).toContain(locale === 'en' ? englishAction : chineseAction);
      expect(message).not.toContain('Changed fields:');
      expect(message).not.toContain('/message');
      expect(message).not.toContain('/target');
    }
  });

  it.each(['en', 'zh'] as const)('keeps supported card versions in the localized guidance in %s', (locale) => {
    creatorLocale.value = locale;
    const message = localizeCreatorStatus('Only verified DaoYuan v5.2／v5.3 alternate openings are supported. Use a supported character card.');
    expect(message).toContain('v5.2／v5.3');
    expect(message).toContain(locale === 'en' ? 'character card' : '角色卡');
  });

  it.each(['en', 'zh'] as const)('shows localized preset availability without its configured origin in %s', (locale) => {
    creatorLocale.value = locale;
    const message = localizeCreatorStatus('The preset directory is unavailable (https://workshop.example). Check the Workshop address or try again later.');
    expect(message).toContain(locale === 'en' ? 'Try again later' : '稍后重试');
    expect(message).not.toContain('workshop.example');
  });
});
