import 'server-only';

import { JSON_MISSING, jsonPointerSegments, readJsonPath } from '@daoyuan/schema/json-pointer';
import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

/**
 * Submission content as feedback sees it: Regex/script entries a locator
 * points into are native bodies, materialized by the caller from their
 * verified resources (`readNativeSubmissionEntries`).
 */
export type ReviewFeedbackLocatorContent = Omit<StoredSubmissionContentData, 'entries'> & Readonly<{
  entries: Readonly<Record<string, unknown>>;
}>;

type ReviewFeedbackLocatorFailureReason =
  | 'target_not_found'
  | 'pointer_not_found'
  | 'text_target_required'
  | 'text_range_out_of_bounds';

type ReviewFeedbackLocatorResolution =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: ReviewFeedbackLocatorFailureReason }>;

const resolved = Object.freeze({ ok: true }) satisfies ReviewFeedbackLocatorResolution;

function unresolved(
  reason: ReviewFeedbackLocatorFailureReason,
): ReviewFeedbackLocatorResolution {
  return Object.freeze({ ok: false, reason });
}

function textPositionExists(
  lines: readonly string[],
  position: Readonly<{ line: number; column: number }>,
): boolean {
  const line = lines[position.line - 1];
  return line !== undefined && position.column <= line.length + 1;
}

function textRangeFits(
  text: string,
  range: Readonly<{
    start: Readonly<{ line: number; column: number }>;
    end: Readonly<{ line: number; column: number }>;
  }>,
): boolean {
  const lines = text.split('\n');
  return textPositionExists(lines, range.start)
    && textPositionExists(lines, range.end);
}

function targetForLocator(
  content: ReviewFeedbackLocatorContent,
  locator: ValidationLocatorV1,
): unknown {
  switch (locator.area) {
    case 'package': {
      const { package: packageIdentity, ...authoringRoot } = content;
      return { ...authoringRoot, version: packageIdentity.version, displayName: packageIdentity.displayName };
    }
    case 'version':
      return content.package;
    case 'relations': {
      const relations = locator.target.relation === 'dependency' ? content.dependencies : content.conflicts;
      return readJsonPath(relations, [locator.target.targetId]);
    }
    case 'entries':
      return readJsonPath(content.entries, [locator.target.entryId]);
    case 'assets':
      return readJsonPath(content.assets, [locator.target.assetId]);
    case 'styles':
      return readJsonPath(content.styles, [locator.target.path]);
    case 'readme':
      return content.readme ?? JSON_MISSING;
  }
}

/**
 * Resolves reviewer-authored feedback only against the immutable submission.
 * Syntax remains owned by the shared locator Zod schema; this function proves
 * that the syntactically valid target, pointer, and optional text range exist.
 * A pointer into a Regex/script body needs that entry materialized first; see
 * `reviewFeedbackLocatorEntryIds`.
 */
export function resolveReviewFeedbackLocator(
  content: ReviewFeedbackLocatorContent,
  locator: ValidationLocatorV1,
): ReviewFeedbackLocatorResolution {
  const target = targetForLocator(content, locator);
  if (target === JSON_MISSING) return unresolved('target_not_found');
  const value = 'pointer' in locator ? readJsonPath(target, jsonPointerSegments(locator.pointer)) : target;
  if (value === JSON_MISSING) return unresolved('pointer_not_found');

  if ('textRange' in locator && locator.textRange !== undefined) {
    if (typeof value !== 'string') {
      return unresolved('text_target_required');
    }
    if (!textRangeFits(value, locator.textRange)) {
      return unresolved('text_range_out_of_bounds');
    }
  }
  return resolved;
}

/**
 * The entries whose native body the locators point into. Only these need
 * their resources read; a locator of the entry itself resolves on the
 * reference and other areas never read resources.
 */
export function reviewFeedbackLocatorEntryIds(locators: readonly ValidationLocatorV1[]): readonly string[] {
  return [...new Set(locators.flatMap((locator) => (
    locator.area === 'entries'
      && (('pointer' in locator && locator.pointer !== undefined && locator.pointer !== '')
        || ('textRange' in locator && locator.textRange !== undefined))
      ? [locator.target.entryId]
      : []
  )))];
}
