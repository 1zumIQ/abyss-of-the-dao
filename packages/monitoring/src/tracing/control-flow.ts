import 'server-only';

/**
 * Fixed facts known before the operation starts, such as a delivery attempt or
 * the internal identities a failure record correlates by. Never request, user,
 * package or provider payload values.
 */
export type OperationAttributes = Readonly<Record<string, string | number | boolean>>;

/**
 * Next.js signals redirects, `notFound()`/`forbidden()`/`unauthorized()` and
 * dynamic-rendering bailouts by throwing errors with these stable digests.
 * They are expected navigation, not failed operations.
 */
const FRAMEWORK_CONTROL_FLOW_DIGESTS = [
  'NEXT_REDIRECT',
  'NEXT_HTTP_ERROR_FALLBACK;',
  'NEXT_NOT_FOUND',
  'DYNAMIC_SERVER_USAGE',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
] as const;

export function isFrameworkControlFlow(error: unknown): boolean {
  try {
    if (typeof error !== 'object' || error === null) return false;
    const digest: unknown = Object.getOwnPropertyDescriptor(error, 'digest')?.value;
    return typeof digest === 'string'
      && FRAMEWORK_CONTROL_FLOW_DIGESTS.some(prefix => digest.startsWith(prefix));
  } catch {
    return false;
  }
}

/** A span `end` closes; a failure is passed as raised, so an `undefined` error is still a failure. */
export type OperationSpan = Readonly<{
  end: (failure?: Readonly<{ error: unknown }>) => void;
}>;

/** The async context current when it was captured: `run` enters it, `release` frees it. */
export type CapturedAsyncContext = Readonly<{
  run: <X>(work: () => X) => X;
  release: () => void;
}>;

/**
 * An operation span that work can run inside. `enter` is present only while
 * the invocation is traced: it runs `work` with the span active, so the spans
 * and subrequests `work` starts are the span's children. After `end` it runs
 * `work` where it is.
 */
export type ActiveOperationSpan = OperationSpan & Readonly<{
  enter?: <X>(work: () => X) => X;
}>;
