import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, defineMessages, messageParts, parseLocale, translate, translateDiagnosticCode } from '@daoyuan/i18n/core';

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

  it('keeps marked values whole and in each language’s order', () => {
    const name = { id: 'ada', text: 'Ada {count}' };
    expect(messageParts(translate(messages, 'en', 'greeting'), { name, count: [3, 4].map(String) }))
      .toEqual(['Hello, ', name, '. You have ', '3', '4', ' messages.']);
    expect(messageParts(translate(messages, 'zh', 'greeting'), { name })).toEqual(['你好，', name, '。你有 ', '{count}', ' 条消息。']);
  });

  it('presents diagnostic codes with localized copy and a safe unknown-code fallback', () => {
    const diagnostics = defineMessages({
      en: { invalid_value: 'Check {field}.', unknown: 'The operation failed. Try again.' },
      zh: { invalid_value: '请检查{field}。', unknown: '操作失败，请重试。' },
    });
    expect(translateDiagnosticCode(diagnostics, 'en', 'invalid_value', 'unknown', { field: 'name' }))
      .toBe('Check name.');
    expect(translateDiagnosticCode(diagnostics, 'zh', 'invalid_value', 'unknown', { field: '名称' }))
      .toBe('请检查名称。');
    for (const code of ['future_code', 'Internal English diagnostic', 'constructor', '__proto__', null, undefined]) {
      expect(translateDiagnosticCode(diagnostics, 'en', code, 'unknown'))
        .toBe('The operation failed. Try again.');
      expect(translateDiagnosticCode(diagnostics, 'zh', code, 'unknown'))
        .toBe('操作失败，请重试。');
    }
  });
});
