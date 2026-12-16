import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import { editorEntryRuleset } from '@daoyuan/rules/entry';
import { jsonPointerFromPath } from '@daoyuan/rules/findings/locators';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

export type LocalEntryIssue = Readonly<{
  pointer: string;
  message: string;
  code: string;
  severity?: 'error' | 'warning' | 'info';
  textPosition?: Readonly<{ line: number; column: number }>;
}>;

/** Issue paths are relative to the entry body; only a script body has top-level `name` and `data`. */
function humanEntryIssue(
  issue: z.core.$ZodIssue,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const field = String(issue.path.at(-1) ?? 'field');
  if (field === 'scriptName' || (field === 'name' && issue.path.length === 1)) {
    return translate(messages, locale, "humanentryissue.theScriptNameMustNotBeEmptyOrHave");
  }
  if (issue.path[0] === 'data') {
    return translate(messages, locale, "humanentryissue.scriptDataMustBeAJsonObject");
  }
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
function isDraftTransientTypeIssue(entry: WorkshopDraftAddedEntry, issue: z.core.$ZodIssue): boolean {
  if (issue.code !== 'invalid_type' && issue.code !== 'invalid_union') return false;
  return typeof draftValueAtPath(entry.content, issue.path) === 'string';
}

/** Issues of an entity body: an addition, or the edited form of a replacement. */
export function localEntryIssues(entry: WorkshopDraftAddedEntry, locale: Locale = DEFAULT_LOCALE): readonly LocalEntryIssue[] {
  const result = runRulesetSync(editorEntryRuleset, entry);
  const seen = new Set<string>();
  return result.results.flatMap((ruleResult) => ruleResult.findings.flatMap((finding) => {
    if (finding.schemaIssue && isDraftTransientTypeIssue(entry, finding.schemaIssue)) {
      return [];
    }
    const normalized: LocalEntryIssue = {
      pointer: jsonPointerFromPath(finding.path),
      message: finding.schemaIssue
        ? humanEntryIssue(finding.schemaIssue, locale)
        : presentFindingCode({
          code: finding.code,
          ...(finding.textRange === undefined ? {} : { textRange: finding.textRange }),
        }, locale),
      code: finding.code,
      severity: ruleResult.severity,
      ...(finding.textRange === undefined ? {} : { textPosition: finding.textRange.start }),
    };
    const identity = JSON.stringify([normalized.pointer, normalized.message, normalized.severity]);
    if (seen.has(identity)) return [];
    seen.add(identity);
    return [normalized];
  }));
}
