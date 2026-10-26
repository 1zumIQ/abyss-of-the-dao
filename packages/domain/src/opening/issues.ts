import type { z } from 'zod';

/** Stable diagnostic identities; consumers own their localized presentation. */
const openingIssueCodes = [
  'protagonistNameRequired',
  'spiritRootRollRequired',
  'spiritRootRerollRequired',
  'spiritRootRollMissing',
  'realmUnavailable',
  'realmReset',
  'manualFortunesUnavailable',
  'companionsUnavailable',
  'addingCompanionsUnavailable',
  'editingCompanionsUnavailable',
  'companionSelectionRequired',
  'fieldTargetMismatch',
  'duplicateEffectiveFortunes',
  'openingTextEmpty',
  'openingTextTooLong',
  'openingTextHtml',
  'openingTextCodeFence',
  'openingTextVariableControls',
  'openingTextCreatorPlaceholder',
  'fixedOpeningFormat',
  'malformedText',
  'unsafeName',
  'duplicateTechniqueName',
  'duplicateFortuneName',
  'duplicateCompanionName',
  'emptyPartialPreset',
  'presetTooLarge',
  'contentTooLong',
  'invalidContent',
  'spiritRootRollsExhausted',
  'fortuneRollsExhausted',
  'customSelectionActive',
  'customSelectionUnavailable',
  'fortuneUnavailable',
  'cheatUnavailable',
  'invalidSpiritRootRolls',
  'fortuneRollLimitExceeded',
  'trueFortunesUnavailable',
  'unverifiedFortuneCandidates',
  'duplicateFortuneCandidates',
  'heavyRequiresEro',
  'selectionOutsideCandidates',
  'tooManySelectedPerCategory',
  'fortuneOutsideSourceCard',
  'trueFortuneOutsideRandomRange',
  'spiritRootNotOriginal',
] as const;

export type OpeningIssueCode = typeof openingIssueCodes[number];
const knownOpeningIssues: ReadonlySet<string> = new Set(openingIssueCodes);

/** A rule violation thrown by opening operations; `code` is the display contract. */
export class OpeningRuleError extends Error {
  readonly code: OpeningIssueCode;

  constructor(code: OpeningIssueCode, options?: ErrorOptions) {
    super(`Opening rule violation: ${code}`, options);
    this.name = 'OpeningRuleError';
    this.code = code;
  }
}

/** Zod refinement params that tag a schema issue with its opening code. */
export function openingIssueParams(code: OpeningIssueCode): { params: { openingIssue: OpeningIssueCode } } {
  return { params: { openingIssue: code } };
}

/** Reads the opening code from a schema issue, falling back to a generic length or format code. */
export function openingSchemaIssueCode(issue: z.core.$ZodIssue): OpeningIssueCode {
  const code: unknown = issue.code === 'custom' ? issue.params?.openingIssue : undefined;
  if (typeof code === 'string' && knownOpeningIssues.has(code)) return code as OpeningIssueCode;
  return issue.code === 'too_big' ? 'contentTooLong' : 'invalidContent';
}
