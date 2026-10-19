import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, defineMessages, parseLocale, translate } from '@daoyuan/i18n/core';

const messages = defineMessages({
  en: { greeting: 'Hello, {name}. You have {count} messages.' },
  zh: { greeting: '你好，{name}。你有 {count} 条消息。' },
});

describe('translation contracts', () => {
  it('defaults to English and accepts only the supported explicit locale tokens', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(parseLocale('en')).toBe('en');
    expect(parseLocale('zh')).toBe('zh');
    for (const input of ['fr', 'zh-CN', '', null, { locale: 'zh' }, 1]) {
      expect(parseLocale(input)).toBeNull();
    }
  });

  it('selects a complete translation and interpolates named parameters literally', () => {
    expect(translate(messages, 'en', 'greeting', { name: '$&', count: 3 }))
      .toBe('Hello, $&. You have 3 messages.');
    expect(translate(messages, 'zh', 'greeting', { name: 'Ada', count: 3 }))
      .toBe('你好，Ada。你有 3 条消息。');
  });
});
