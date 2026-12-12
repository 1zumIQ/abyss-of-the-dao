import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  SUPPORTED_LOCALES,
  defineMessages,
  parseLocale,
  translate,
  translateDiagnosticCode,
} from '@daoyuan/i18n/core';

const sampleMessages = defineMessages({
  en: {
    greeting: 'Hello {name}, count {count}',
    fallback: 'Unknown error',
    E_CODE: 'Code {detail}',
  },
  zh: {
    greeting: '你好 {name}，数量 {count}',
    fallback: '未知错误',
    E_CODE: '错误 {detail}',
  },
});

describe('i18n locale parsing, placeholder interpolation & prototype-safe diagnostic codes', () => {
  it('only accepts declared locales in parseLocale and preserves arbitrary parameter values without re-interpolation', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SUPPORTED_LOCALES),
        fc.string({ maxLength: 32 }),
        fc.integer({ min: -10_000, max: 10_000 }),
        (locale, name, count) => {
          expect(parseLocale(locale)).toBe(locale);
          const rendered = translate(sampleMessages, locale, 'greeting', { name, count });
          expect(rendered).toContain(name);
          expect(rendered).toContain(String(count));
        },
      ),
      { numRuns: 150, seed: 20261232 },
    );
  });

  it('fills each placeholder once with its own parameter and leaves every other brace as written', () => {
    const nameArb = fc.oneof(
      fc.constantFrom('name', 'count', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '0', '_'),
      fc.stringMatching(/^\w{1,6}$/u),
    );
    // Literal text never forms `{word}` on its own: braces appear only around non-word text.
    const literalArb = fc.oneof(
      fc.string({ unit: fc.constantFrom('a', ' ', '}', '林', '\u{1F600}', '$', '&'), maxLength: 6 }),
      fc.constantFrom('{a-b}', '{}', '{ name }', '{{', '$&'),
    );
    const partArb = fc.oneof(literalArb.map((text) => ({ text })), nameArb.map((name) => ({ name })));
    fc.assert(
      fc.property(
        fc.array(partArb, { maxLength: 6 }),
        fc.dictionary(nameArb, fc.oneof(fc.string({ maxLength: 8 }), fc.integer(), fc.constantFrom('{name}', '$&', '$1')), { maxKeys: 4 }),
        fc.constantFrom(...SUPPORTED_LOCALES),
        (parts, parameters, locale) => {
          const template = parts.map((part) => ('text' in part ? part.text : `{${part.name}}`)).join('');
          // A literal ending in `{` before a placeholder would form a new one; keep the template's own reading.
          fc.pre(!/\{\{\w+\}/u.test(template));
          const expected = parts.map((part) => {
            if ('text' in part) return part.text;
            return Object.hasOwn(parameters, part.name) ? String(parameters[part.name]) : `{${part.name}}`;
          }).join('');
          const messages = defineMessages({ en: { message: template }, zh: { message: template } });
          expect(translate(messages, locale, 'message', parameters)).toBe(expected);
        },
      ),
      { numRuns: 200, seed: 20261234 },
    );
  });

  it('never resolves inherited Object.prototype keys in translateDiagnosticCode', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SUPPORTED_LOCALES),
        fc.oneof(
          fc.constantFrom('__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', '', null, undefined),
          fc.string({ maxLength: 24 }).filter((s) => s !== 'E_CODE' && s !== 'greeting' && s !== 'fallback'),
        ),
        (locale, code) => {
          expect(translateDiagnosticCode(sampleMessages, locale, code, 'fallback')).toBe(
            sampleMessages[locale].fallback,
          );
          if (typeof code === 'string' && !SUPPORTED_LOCALES.includes(code as (typeof SUPPORTED_LOCALES)[number])) {
            expect(parseLocale(code)).toBeNull();
          }
        },
      ),
      { numRuns: 150, seed: 20261233 },
    );
  });
});
