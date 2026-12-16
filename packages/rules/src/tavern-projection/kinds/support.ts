import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

export type WorkshopDymodTavernIncompatibilityCode =
  | 'worldbook_primary_keywords_out_of_range'
  | 'worldbook_secondary_keywords_out_of_range'
  | 'worldbook_vectorized_secondary_filter_incompatible'
  | 'worldbook_projection_incompatible'
  | 'regex_trim_strings_out_of_range'
  | 'regex_projection_incompatible';

export type WorkshopDymodTavernIncompatibilityFinding = Readonly<{
  code: WorkshopDymodTavernIncompatibilityCode;
  path: readonly string[];
  message: string;
}>;

export function finding(
  code: WorkshopDymodTavernIncompatibilityCode,
  path: readonly string[],
  message: string,
): WorkshopDymodTavernIncompatibilityFinding {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

type ProjectionIssue = Readonly<{ path: readonly PropertyKey[] }>;

export function issueAt(
  issues: readonly ProjectionIssue[],
  ...prefix: readonly PropertyKey[]
): ProjectionIssue | undefined {
  return issues.find(({ path }) => prefix.every(
    (segment, index) => path[index] === segment,
  ));
}

export function sourceListPath(
  sourceField: string,
  issue: ProjectionIssue,
  targetPrefixLength: number,
): readonly string[] {
  const index = issue.path[targetPrefixLength];
  return typeof index === 'number'
    ? [sourceField, String(index)]
    : [sourceField];
}

/**
 * A Tavern value that no Entry Content projects to: an inverse projection
 * never returns content whose forward projection differs from its input.
 */
export class WorkshopTavernOriginalUnrepresentableError extends TypeError {
  constructor(readonly tavernKind: 'worldbook' | 'regex', options?: ErrorOptions) {
    super(`Tavern ${tavernKind} cannot be represented as Workshop Entry Content`, options);
    this.name = 'WorkshopTavernOriginalUnrepresentableError';
  }
}

/** Requires the forward projection of restored content to equal the Tavern value it was restored from. */
export function assertSameTavernProjection(
  tavernKind: 'worldbook' | 'regex',
  projected: unknown,
  expected: unknown,
): void {
  if (projected === null || !canonicalJsonEquals(projected, expected)) {
    throw new WorkshopTavernOriginalUnrepresentableError(tavernKind);
  }
}
