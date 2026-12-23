import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import pc from 'picocolors';

/** A remote request of the image tools that outlived its deadline. */
export class RemoteRequestTimedOut extends Data.TaggedError('RemoteRequestTimedOut')<{
  readonly request: string;
  readonly timeoutMs: number;
  readonly idle: boolean;
}> {
  constructor(facts: Readonly<{ request: string; timeoutMs: number; idle: boolean }>) {
    super(facts);
    this.name = 'TimeoutError';
    this.message = facts.idle
      ? `${facts.request} was idle for ${facts.timeoutMs}ms`
      : `${facts.request} exceeded ${facts.timeoutMs}ms`;
  }
}

/**
 * One exchange under one deadline: the request and the reading of its body
 * together. Running out of time interrupts the exchange, which aborts the
 * signal handed to `fetch`, so a body that stalls after its headers is
 * cancelled too. Any other failure is raised as the exchange raised it.
 */
export function boundedRequest<A>(
  request: string,
  timeoutMs: number,
  exchange: (signal: AbortSignal) => Promise<A>,
): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: exchange, catch: (cause) => cause }).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.fail(new RemoteRequestTimedOut({ request, timeoutMs, idle: false })),
    }),
  );
}

type RetryPolicy = Readonly<{
  /** Retries after the first attempt. */
  retries?: number;
  /** The first retry's delay; each later one doubles it, plus up to 20% jitter. */
  delayMs?: number;
  /** Supplies the jitter; tests pin it. */
  random?: () => number;
}>;

/**
 * Retries a failure of `operation` with exponential backoff, warning before
 * each retry; the last failure is raised as it was.
 */
export function retrying<A>(
  operation: Effect.Effect<A, unknown>,
  contextName: string,
  { retries = 3, delayMs = 1_000, random = Math.random }: RetryPolicy = {},
): Effect.Effect<A, unknown> {
  // The retry bound is part of the schedule, so it warns only before a retry that happens.
  const backoff = Schedule.max([Schedule.exponential(delayMs), Schedule.recurs(retries)]).pipe(
    Schedule.modifyDelay(({ duration, attempt, input }) => Effect.sync(() => {
      const delay = Duration.toMillis(duration);
      const totalDelay = delay + random() * 0.2 * delay;
      console.warn(pc.yellow(
        `\n⚠ [Retry ${attempt}/${retries}] ${contextName}; retrying in ${
          Math.round(totalDelay)
        }ms: ${input instanceof Error ? input.message : String(input)}`,
      ));
      return Duration.millis(totalDelay);
    })),
  );
  return operation.pipe(Effect.retry(backoff));
}
