// @vitest-environment node

import { afterEach, describe, expect, it } from 'vitest';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';
import { ccText, creatorLocale, creatorMessageOf, CreatorError } from './i18n';

afterEach(() => { creatorLocale.value = 'en'; });

function render(error: unknown): string {
  const message = creatorMessageOf(error, 'The operation did not complete. Retry.');
  return ccText(message.key, message.params);
}

describe('character creator failure messages', () => {
  it.each(['en', 'zh'] as const)('explains how to continue after a target reload in %s', (locale) => {
    creatorLocale.value = locale;
    const error = new CreatorError('The active character or chat is temporarily unavailable or changed. Wait for the chat to reload or reopen the creator.',
      undefined, 'Changed fields: /target (chatState.characterId unavailable).');
    const message = render(error);
    expect(message).toContain(locale === 'en' ? 'Wait a moment or reopen the creator' : '重新加载，请稍候或重新打开创建器');
    expect(message).not.toContain('Changed fields');
  });

  it.each(['en', 'zh'] as const)('shows a localized recovery action without conflict diagnostics in %s', (locale) => {
    creatorLocale.value = locale;
    const error = new CreatorError('The saved result still needs confirmation.', undefined,
      'The saved result still needs confirmation. Changed fields: /message/extra/ownership.');
    const message = render(error);
    expect(message).toContain(locale === 'en' ? 'Continue opening' : '继续开局');
    expect(message).not.toContain('Changed fields');
    expect(error.message).toContain('/message/extra/ownership');
  });

  it.each(['en', 'zh'] as const)('keeps message parameters in %s', (locale) => {
    creatorLocale.value = locale;
    const message = render(new CreatorError('Use a supported DaoYuan character card ({versions}).', { versions: 'v5.2／v5.3' }));
    expect(message).toContain('v5.2／v5.3');
    expect(message).toContain(locale === 'en' ? 'character card' : '角色卡');
  });

  it.each(['en', 'zh'] as const)('states the enforced opening text limit in %s', (locale) => {
    creatorLocale.value = locale;
    expect(render(new OpeningRuleError('openingTextTooLong'))).toContain('65,536');
  });

  it.each(['en', 'zh'] as const)('localizes opening rule codes and hides unexpected errors in %s', (locale) => {
    creatorLocale.value = locale;
    expect(render(new OpeningRuleError('fortuneRollsExhausted'))).toContain(locale === 'en' ? 'No fortune rolls' : '气运抽取次数');
    const unexpected = render(new Error('internal stack detail'));
    expect(unexpected).not.toContain('internal stack detail');
    expect(unexpected).toBe(ccText('The operation did not complete. Retry.'));
  });
});
