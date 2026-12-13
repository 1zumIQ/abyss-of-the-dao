import 'server-only';

import { revalidatePath } from 'next/cache';
import { secretsEqual } from '@daoyuan/crypto/secret';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const APPLAUSE_CRON_TOKEN_ENV = 'APPLAUSE_CRON_TOKEN';
export const APPLAUSE_CRON_TOKEN_HEADER = 'x-applause-cron-token';
export const APPLAUSE_CRON_ROUTE_PATH = '/api/cron/applause-revalidate';
const DEFAULT_WIKI_ORIGIN = 'https://daoyuan.mayuworld.com';

/**
 * The weekly cron is a private trigger: without the deployment var it is
 * disabled entirely (fail closed) instead of exposing an unauthenticated
 * revalidation endpoint.
 */
function readCronToken(env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  return env[APPLAUSE_CRON_TOKEN_ENV]?.trim() || undefined;
}

export function isAuthorizedCronRequest(
  request: Request,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const token = readCronToken(env);
  if (!token) return false;
  const header = request.headers.get(APPLAUSE_CRON_TOKEN_HEADER);
  return header !== null && secretsEqual(header, token);
}

export function buildWeeklyCronRequest(origin: string, token: string): Request {
  return new Request(`${origin}${APPLAUSE_CRON_ROUTE_PATH}`, {
    method: 'POST',
    headers: {
      [APPLAUSE_CRON_TOKEN_HEADER]: token,
    },
    redirect: 'manual',
  });
}

function wikiCronOrigin(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim();
  return siteUrl ?? DEFAULT_WIKI_ORIGIN;
}

export type WeeklyCronDispatchResult =
  | { dispatched: false }
  | { dispatched: true; status: number };

export type WeeklyCronDispatchOptions = {
  env?: Readonly<Record<string, string | undefined>>;
  log?: (record: Record<string, unknown>) => void;
  /** The Cron trigger's scheduled time, identifying this run in its failure record. */
  scheduledTime?: number;
};

type WeeklyCronFailurePhase = 'dispatch' | 'response';

/** The redirect target's pathname; a query could carry credentials. */
function redirectPathname(response: Response): string | null {
  const location = response.headers.get('location');
  if (location === null) return null;
  try {
    return new URL(location, 'https://wiki.invalid').pathname;
  } catch {
    return null;
  }
}

/**
 * One `applause_cron_failure` record for this run. The rethrown error still
 * fails the scheduled invocation, whose `withSentry` wrapper captures it once
 * more: the Sentry client marks an error it captured and skips it the second
 * time, which holds without the dedupe integration that
 * `cloudflareServerSentryOptions` leaves out (proved in the Worker's Sentry
 * test), and the Worker's entry wrapper skips an error a record already holds.
 */
function reportWeeklyCronFailure(
  phase: WeeklyCronFailurePhase,
  options: WeeklyCronDispatchOptions,
  error: unknown,
  response?: Response,
): void {
  logWikiServerFailure({
    event: 'applause_cron_failure',
    operation: 'revalidate_weekly_applause',
    stage: phase,
    route: APPLAUSE_CRON_ROUTE_PATH,
    scheduledAt: options.scheduledTime === undefined ? null : new Date(options.scheduledTime).toISOString(),
    // The route has not confirmed revalidation; a dispatch error leaves it unknown.
    revalidation: phase === 'dispatch' ? 'unknown' : 'not_confirmed',
    ...(response === undefined ? {} : {
      status: response.status,
      redirected: response.redirected,
      redirectPath: redirectPathname(response),
    }),
    ...readRuntimeFailureFacts(error),
  }, error);
}

/**
 * The weekly scheduled() entry point: dispatches one internal POST to the
 * revalidation route and fails closed when the deployment token is absent.
 * `dispatch` runs the request through the real vinext fetch handler so the
 * route executes inside a request context (edge purge included).
 */
export function dispatchWeeklyCronRevalidation(
  dispatch: (request: Request) => Promise<Response>,
  options: WeeklyCronDispatchOptions = {},
): Promise<WeeklyCronDispatchResult> {
  return runPromise(Effect.gen(function* () {
    const token = readCronToken(options.env);
    if (!token) {
      options.log?.({
        event: 'skipped',
        reason: `missing ${APPLAUSE_CRON_TOKEN_ENV}`,
      });
      return { dispatched: false };
    }
    const request = buildWeeklyCronRequest(wikiCronOrigin(options.env), token);
    const response = yield* portStep(() => dispatch(request)).pipe(
      Effect.tapError((error) => Effect.sync(() => reportWeeklyCronFailure('dispatch', options, error))),
    );
    if (response.status !== 204 || response.redirected) {
      // Discarding the rejected body is cleanup; the status failure reported and raised below is the one to diagnose.
      yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
      const error = new Error(`Weekly applause cron revalidation returned HTTP ${response.status}`);
      reportWeeklyCronFailure('response', options, error, response);
      return yield* Effect.fail(error);
    }
    options.log?.({
      event: 'completed',
      status: response.status,
    });
    return { dispatched: true, status: response.status };
  }));
}

/**
 * Invalidates both locales of the Gallery page route (whose previous-week Top N
 * changes at the Beijing Monday boundary) and every page of the rankings
 * subtree, whose layout-scoped tag each of them carries without a layout file.
 * Matching cached pages regenerate on demand; closed periods render
 * identical content and simply re-fill.
 */
export function revalidateWeeklyApplausePages(): number {
  revalidatePath('/[locale]/(route-modal)/[version]/(gallery)', 'page');
  revalidatePath('/[locale]/(route-modal)/applause/rankings', 'layout');
  return 2;
}
