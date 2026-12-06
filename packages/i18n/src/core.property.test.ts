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
