import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import type { ScriptCodeFindingCode } from '@daoyuan/rules/entry';

import { messages } from './messages';

const SCRIPT_CODE_FINDING_MESSAGES: Readonly<Record<ScriptCodeFindingCode, keyof typeof messages.en>> = {
  script_syntax_invalid: 'scriptcodefinding.syntaxInvalid',
  script_nesting_exceeded: 'scriptcodefinding.nestingExceeded',
  script_inline_end_tag: 'scriptcodefinding.inlineEndTag',
  script_static_import_unsupported: 'scriptcodefinding.staticImport',
  script_reexport_unsupported: 'scriptcodefinding.reexport',
  script_dynamic_import_unsupported: 'scriptcodefinding.dynamicImport',
};

function isScriptCodeFindingCode(code: string): code is ScriptCodeFindingCode {
  return Object.hasOwn(SCRIPT_CODE_FINDING_MESSAGES, code);
}

/**
 * Localized presentation of a Rules script code finding. The English Rules
 * message stays the authoritative reason and follows the localized summary.
 */
export function presentScriptCodeFinding(
  finding: Readonly<{
    code: string;
    message: string;
    textRange?: Readonly<{ start: Readonly<{ line: number; column: number }> }>;
  }>,
  locale: Locale = DEFAULT_LOCALE,
): string | null {
  if (!isScriptCodeFindingCode(finding.code) || finding.textRange === undefined) return null;
  return translate(messages, locale, SCRIPT_CODE_FINDING_MESSAGES[finding.code], {
    value1: String(finding.textRange.start.line),
    value2: String(finding.textRange.start.column),
    value3: finding.message,
  });
}
