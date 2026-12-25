import * as z from 'zod';

/** The issues of a rejected parse, with union branches flattened. */
export function zodIssues(run: () => unknown): z.core.$ZodIssue[] {
  try {
    run();
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    const flatten = (issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] => issues.flatMap((issue) => (
      issue.code === 'invalid_union'
        ? issue.errors.flatMap((branch) => flatten(branch).map((nested) => ({
          ...nested,
          path: [...issue.path, ...nested.path],
        })))
        : [issue]
    ));
    return flatten(error.issues);
  }
  throw new Error('Expected a ZodError');
}
