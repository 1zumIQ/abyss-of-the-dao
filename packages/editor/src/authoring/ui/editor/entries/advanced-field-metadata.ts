import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import { advancedFieldMessages } from './advanced-field-messages';

export type WorldbookAdvancedFieldMetadata = Readonly<{
  controlSuffix: string;
  meaning: string;
  defaultValue: string;
  validRange: string;
}>;

const CONTROL_SUFFIXES = {
  "useProbability": "use-probability",
  "probability": "probability",
  "depth": "depth",
  "scanDepth": "scan-depth",
  "excludeRecursion": "exclude-recursion",
  "preventRecursion": "prevent-recursion",
  "delayUntilRecursion": "delay-recursion",
  "delayRecursionCount": "delay-recursion-count",
  "selectiveLogic": "selective-logic",
  "wholeWords": "whole-words",
  "caseSensitive": "case-sensitive",
  "group": "group",
  "groupWeight": "group-weight",
  "groupOverride": "group-override",
  "groupScoring": "group-scoring",
  "vectorized": "vectorized",
  "sticky": "sticky",
  "cooldown": "cooldown",
  "delay": "delay",
  "role": "role",
  "outlet": "outlet",
  "automation": "automation",
  "ignoreBudget": "ignore-budget",
  "matchPersona": "match-persona",
  "matchCharacterDescription": "match-character-description",
  "matchCharacterPersonality": "match-character-personality",
  "matchCharacterDepth": "match-character-depth",
  "matchScenario": "match-scenario",
  "matchNotes": "match-notes",
  "triggerNormal": "trigger-normal",
  "triggerContinue": "trigger-continue",
  "triggerImpersonate": "trigger-impersonate",
  "triggerSwipe": "trigger-swipe",
  "triggerRegenerate": "trigger-regenerate",
  "triggerQuiet": "trigger-quiet"
} as const;

export type WorldbookAdvancedFieldKey = keyof typeof CONTROL_SUFFIXES;

export function getWorldbookAdvancedFieldMetadata(field: WorldbookAdvancedFieldKey, locale: Locale = DEFAULT_LOCALE): WorldbookAdvancedFieldMetadata {
  return {
    controlSuffix: CONTROL_SUFFIXES[field],
    meaning: translate(advancedFieldMessages, locale, `${field}.meaning`),
    defaultValue: translate(advancedFieldMessages, locale, `${field}.defaultValue`),
    validRange: translate(advancedFieldMessages, locale, `${field}.validRange`),
  };
}

export function worldbookAdvancedControlId(idPrefix: string, field: WorldbookAdvancedFieldKey): string {
  return `${idPrefix}-${CONTROL_SUFFIXES[field]}`;
}
