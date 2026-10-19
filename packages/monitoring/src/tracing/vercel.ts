import 'server-only';

/** No second tracing SDK; retain the same result and rejection contract. */
export async function traceOperation<Result>(
  _name: string,
  operation: () => Promise<Result>,
): Promise<Result> {
  return operation();
}
