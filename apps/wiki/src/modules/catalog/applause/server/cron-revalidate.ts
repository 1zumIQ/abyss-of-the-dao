import 'server-only';

import { revalidatePath } from 'next/cache';

export const APPLAUSE_CRON_TOKEN_ENV = 'APPLAUSE_CRON_TOKEN';
export const APPLAUSE_CRON_TOKEN_HEADER = 'x-applause-cron-token';
export const APPLAUSE_CRON_ROUTE_PATH = '/api/cron/applause-revalidate';
const DEFAULT_WIKI_ORIGIN = 'https://daoyuan.mayuworld.com';

/**
 * The weekly cron is a private trigger: without the deployment var it is
 * disabled entirely (fail closed) instead of exposing an unauthenticated
 * revalidation endpoint.
 */
export function readCronToken(env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  return env[APPLAUSE_CRON_TOKEN_ENV]?.trim() || undefined;
}

export function isAuthorizedCronRequest(
  request: Request,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const token = readCronToken(env);
  if (!token) return false;
  const header = request.headers.get(APPLAUSE_CRON_TOKEN_HEADER);
  return header === token;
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

export function wikiCronOrigin(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim();
  return siteUrl ?? DEFAULT_WIKI_ORIGIN;
}

export type WeeklyCronDispatchResult =
  | { dispatched: false }
  | { dispatched: true; status: number };

export type WeeklyCronDispatchOptions = {
  env?: Readonly<Record<string, string | undefined>>;
  log?: (record: Record<string, unknown>) => void;
};

async function rejectWeeklyCronResponse(response: Response): Promise<never> {
  await response.body?.cancel().catch(() => undefined);
  throw new Error('Weekly applause cron revalidation failed');
}

/**
 * The weekly scheduled() entry point: dispatches one internal POST to the
 * revalidation route and fails closed when the deployment token is absent.
 * `dispatch` runs the request through the real vinext fetch handler so the
 * route executes inside a request context (edge purge included).
 */
export async function dispatchWeeklyCronRevalidation(
  dispatch: (request: Request) => Promise<Response>,
  options: WeeklyCronDispatchOptions = {},
): Promise<WeeklyCronDispatchResult> {
  const token = readCronToken(options.env);
  if (!token) {
    options.log?.({
      event: 'skipped',
      reason: `missing ${APPLAUSE_CRON_TOKEN_ENV}`,
    });
    return { dispatched: false };
  }
  const request = buildWeeklyCronRequest(wikiCronOrigin(options.env), token);
  const response = await dispatch(request);
  if (response.status !== 204 || response.redirected) {
    await rejectWeeklyCronResponse(response);
  }
  options.log?.({
    event: 'completed',
    status: response.status,
  });
  return { dispatched: true, status: response.status };
}

/**
 * Invalidates both locales of the Gallery page route (whose previous-week Top N
 * changes at the Beijing Monday boundary) and the rankings layout subtree.
 * Matching cached pages regenerate on demand; closed periods render
 * identical content and simply re-fill.
 */
export function revalidateWeeklyApplausePages(): number {
  revalidatePath('/[locale]/(route-modal)/[version]/(gallery)', 'page');
  revalidatePath('/[locale]/(route-modal)/applause/rankings', 'layout');
  return 2;
}
