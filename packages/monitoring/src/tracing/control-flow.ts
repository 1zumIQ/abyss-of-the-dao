import 'server-only';

import { ownValue } from '@daoyuan/monitoring/failure-facts';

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
  if (typeof error !== 'object' || error === null) return false;
  const digest = ownValue(error, 'digest');
  return typeof digest === 'string'
    && FRAMEWORK_CONTROL_FLOW_DIGESTS.some(prefix => digest.startsWith(prefix));
}

/** The async context current when it was captured: `run` enters it, `release` frees it. */
export type CapturedAsyncContext = Readonly<{
  run: <X>(work: () => X) => X;
  release: () => void;
}>;

/**
 * An operation span that work can run inside. `enter` is present only while
 * the invocation is traced: it runs `work` with the span active, so the spans
 * and subrequests `work` starts are the span's children. After `end` it runs
 * `work` where it is. `end` takes the facts the work settled, such as the
 * reason of an expected rejection, which only a traced invocation keeps.
 */
export type ActiveOperationSpan = Readonly<{
  end: (failure?: Readonly<{ error: unknown }>, attributes?: OperationAttributes) => void;
  enter?: <X>(work: () => X) => X;
}>;
