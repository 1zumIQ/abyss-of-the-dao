import { messages } from '@/modules/authoring/ui/editor/entries/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import type { DraftEntryV1 } from '@/modules/content/domain';
import { editorEntryRuleset } from '@/modules/content/domain/entry-rules';
import { jsonPointerFromPath } from '@/modules/validation/domain';

export type LocalEntryIssue = Readonly<{
  pointer: string;
  message: string;
  code: string;
  severity?: 'error' | 'warning' | 'info';
}>;

function humanEntryIssue(issue: z.core.$ZodIssue, locale: Locale = DEFAULT_LOCALE): string {
  const field = String(issue.path.at(-1) ?? 'field');
  if (field === 'scriptName') return translate(messages, locale, "humanentryissue.theScriptNameMustNotBeEmptyOrHave");
  if (field === 'findRegex') return translate(messages, locale, "humanentryissue.theMatchExpressionMustNotBeEmpty");
  if (field === 'displayName') return translate(messages, locale, "humanentryissue.theEntityNameMustNotBeEmptyOrHave");
  if (
    field === 'comment'
    && issue.path.some((segment, index) => (
      segment === 'images' && typeof issue.path[index + 1] === 'number'
    ))
  ) {
    return translate(messages, locale, "humanentryissue.theImageDescriptionMustBeValidTextWithoutLeading");
  }
  if (field === 'comment') return translate(messages, locale, "humanentryissue.theEntryNameMustBeValidText");
  if (field === 'maxDepth') return translate(messages, locale, "humanentryissue.maximumDepthMustExceedMinimumDepthAndStayWithin");
  if (issue.code === 'invalid_type') return translate(messages, locale, "humanentryissue.enterAValidValueForThisField");
  if (issue.code === 'too_small' || issue.code === 'too_big') return translate(messages, locale, "humanentryissue.theValueIsOutsideThisFieldSValidRange");
  return translate(messages, locale, "humanentryissue.theInputDoesNotMeetThisFieldSPublication");
}

function draftValueAtPath(value: unknown, path: readonly PropertyKey[]): unknown {
  let current = value;
  for (const segment of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<PropertyKey, unknown>)[segment];
  }
  return current;
}

/** Draft numeric fields may temporarily contain strings, while this validator uses the strict publication schema. Filter type errors for string draft values to avoid false positives. Full submission validation still enforces real format and range errors. */
function isDraftTransientTypeIssue(entry: DraftEntryV1, issue: z.core.$ZodIssue): boolean {
  if (issue.code !== 'invalid_type' && issue.code !== 'invalid_union') return false;
  return typeof draftValueAtPath(entry.content, issue.path) === 'string';
}

export function localEntryIssues(entry: DraftEntryV1, locale: Locale = DEFAULT_LOCALE): readonly LocalEntryIssue[] {
  const result = runRulesetSync(editorEntryRuleset, entry);
  const seen = new Set<string>();
  return result.results.flatMap((ruleResult) => ruleResult.findings.flatMap((finding) => {
    if (finding.schemaIssue && isDraftTransientTypeIssue(entry, finding.schemaIssue)) {
      return [];
    }
    const normalized: LocalEntryIssue = {
      pointer: jsonPointerFromPath(finding.path),
      message: finding.schemaIssue ? humanEntryIssue(finding.schemaIssue, locale) : finding.message,
      code: finding.code,
      severity: ruleResult.severity,
    };
    const identity = JSON.stringify([normalized.pointer, normalized.message, normalized.severity]);
    if (seen.has(identity)) return [];
    seen.add(identity);
    return [normalized];
  }));
}
