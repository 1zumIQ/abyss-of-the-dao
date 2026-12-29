import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import { editorEntryRuleset } from '@daoyuan/rules/entry/editor';
import { formatJsonPointer, readJsonPath } from '@daoyuan/schema/json-pointer';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

export type LocalEntryIssue = Readonly<{
  pointer: string;
  message: string;
  code: string;
  severity?: 'error' | 'warning' | 'info';
}>;

/** Issue paths are relative to the entry body. */
function humanEntryIssue(
  issue: z.core.$ZodIssue,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const field = String(issue.path.at(-1) ?? 'field');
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
  if (issue.code === 'invalid_type') return translate(messages, locale, "humanentryissue.enterAValidValueForThisField");
  if (issue.code === 'too_small' || issue.code === 'too_big') return translate(messages, locale, "humanentryissue.theValueIsOutsideThisFieldSValidRange");
  return translate(messages, locale, "humanentryissue.theInputDoesNotMeetThisFieldSPublication");
}

type EntityEntry = WorkshopEntityEntry<WorkshopDraftAddedEntry>;

/** Draft numeric fields may temporarily contain strings, while this validator uses the strict publication schema. Filter type errors for string draft values to avoid false positives. Full submission validation still enforces real format and range errors. */
function isDraftTransientTypeIssue(entry: EntityEntry, issue: z.core.$ZodIssue): boolean {
  if (issue.code !== 'invalid_type' && issue.code !== 'invalid_union') return false;
  return typeof readJsonPath(entry.content, issue.path.map(String)) === 'string';
}

// The row badge and form read the same snapshot. Each edit replaces the entry.
const snapshotIssues = new WeakMap<EntityEntry, { locale: Locale; issues: readonly LocalEntryIssue[] }>();

/** Issues of an entity body: an addition, or the edited form of a replacement. */
export function localEntryIssues(entry: EntityEntry, locale: Locale = DEFAULT_LOCALE): readonly LocalEntryIssue[] {
  const cached = snapshotIssues.get(entry);
  if (cached?.locale === locale) return cached.issues;
  const result = runRulesetSync(editorEntryRuleset, entry);
  const seen = new Set<string>();
  const issues = result.results.flatMap((ruleResult) => ruleResult.findings.flatMap((finding) => {
    if (finding.schemaIssue && isDraftTransientTypeIssue(entry, finding.schemaIssue)) {
      return [];
    }
    const normalized: LocalEntryIssue = {
      pointer: formatJsonPointer(finding.path),
      message: finding.schemaIssue
        ? humanEntryIssue(finding.schemaIssue, locale)
        : presentFindingCode({
          code: finding.code,
          ...(finding.textRange === undefined ? {} : { textRange: finding.textRange }),
        }, locale),
      code: finding.code,
      severity: ruleResult.severity,
    };
    const identity = JSON.stringify([normalized.pointer, normalized.message, normalized.severity]);
    if (seen.has(identity)) return [];
    seen.add(identity);
    return [normalized];
  }));
  snapshotIssues.set(entry, { locale, issues });
  return issues;
}
