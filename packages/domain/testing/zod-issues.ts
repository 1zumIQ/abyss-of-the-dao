import { expect } from 'vitest';
import * as z from 'zod';

type ZodIssueLeaf = z.core.$ZodIssue & { path: PropertyKey[] };

/** Leaf issues of the ZodError `run` throws, with union branches flattened to absolute paths. */
export function zodIssuesThrownBy(run: () => unknown): ZodIssueLeaf[] {
  try {
    run();
  } catch (error) {
    if (error instanceof z.ZodError) return flattenZodIssues(error.issues);
    throw error;
  }
  throw new Error('Expected a ZodError');
}

function flattenZodIssues(issues: readonly z.core.$ZodIssue[], base: readonly PropertyKey[] = []): ZodIssueLeaf[] {
  return issues.flatMap((issue) => {
    const path = [...base, ...issue.path];
    if (issue.code === 'invalid_union' && issue.errors.some((branch) => branch.length > 0)) {
      return issue.errors.flatMap((branch) => flattenZodIssues(branch, path));
    }
    return [{ ...issue, path }];
  });
}

export function zodIssue(
  path: readonly PropertyKey[],
  code: z.core.$ZodIssue['code'],
  fields: Record<string, unknown> = {},
): unknown {
  return expect.objectContaining({ path, code, ...fields });
}
