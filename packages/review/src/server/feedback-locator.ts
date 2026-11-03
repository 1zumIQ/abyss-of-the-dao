import 'server-only';

import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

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

function decodePointerSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}

function resolvePointer(root: unknown, pointer: string | undefined): Readonly<{
  found: boolean;
  value?: unknown;
}> {
  if (pointer === undefined || pointer === '') {
    return Object.freeze({ found: true, value: root });
  }

  let current = root;
  for (const encodedSegment of pointer.slice(1).split('/')) {
    const segment = decodePointerSegment(encodedSegment);
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/u.test(segment)) {
        return Object.freeze({ found: false });
      }
      const index = Number(segment);
      if (!Number.isSafeInteger(index) || index >= current.length) {
        return Object.freeze({ found: false });
      }
      current = current[index];
      continue;
    }
    if (
      current === null
      || typeof current !== 'object'
      || !Object.hasOwn(current, segment)
    ) {
      return Object.freeze({ found: false });
    }
    current = (current as Readonly<Record<string, unknown>>)[segment];
  }
  return Object.freeze({ found: true, value: current });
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
  content: StoredSubmissionContentData,
  locator: ValidationLocatorV1,
): Readonly<{ found: boolean; value?: unknown }> {
  switch (locator.area) {
    case 'package': {
      const { package: packageIdentity, ...authoringRoot } = content;
      return Object.freeze({
        found: true,
        value: Object.freeze({
          ...authoringRoot,
          version: packageIdentity.version,
          displayName: packageIdentity.displayName,
        }),
      });
    }
    case 'version':
      return Object.freeze({ found: true, value: content.package });
    case 'relations': {
      const relations = locator.target.relation === 'dependency'
        ? content.dependencies
        : content.conflicts;
      return Object.hasOwn(relations, locator.target.targetId)
        ? Object.freeze({ found: true, value: relations[locator.target.targetId] })
        : Object.freeze({ found: false });
    }
    case 'entries':
      return Object.hasOwn(content.entries, locator.target.entryId)
        ? Object.freeze({ found: true, value: content.entries[locator.target.entryId] })
        : Object.freeze({ found: false });
    case 'assets':
      return Object.hasOwn(content.assets, locator.target.assetId)
        ? Object.freeze({ found: true, value: content.assets[locator.target.assetId] })
        : Object.freeze({ found: false });
    case 'styles':
      return Object.hasOwn(content.styles, locator.target.path)
        ? Object.freeze({ found: true, value: content.styles[locator.target.path] })
        : Object.freeze({ found: false });
    case 'readme':
      return content.readme === null
        ? Object.freeze({ found: false })
        : Object.freeze({ found: true, value: content.readme });
  }
}

/**
 * Resolves reviewer-authored feedback only against the immutable submission.
 * Syntax remains owned by the shared locator Zod schema; this function proves
 * that the syntactically valid target, pointer, and optional text range exist.
 */
export function resolveReviewFeedbackLocator(
  content: StoredSubmissionContentData,
  locator: ValidationLocatorV1,
): ReviewFeedbackLocatorResolution {
  const target = targetForLocator(content, locator);
  if (!target.found) return unresolved('target_not_found');

  const pointed = 'pointer' in locator
    ? resolvePointer(target.value, locator.pointer)
    : target;
  if (!pointed.found) return unresolved('pointer_not_found');

  if ('textRange' in locator && locator.textRange !== undefined) {
    if (typeof pointed.value !== 'string') {
      return unresolved('text_target_required');
    }
    if (!textRangeFits(pointed.value, locator.textRange)) {
      return unresolved('text_range_out_of_bounds');
    }
  }
  return resolved;
}
