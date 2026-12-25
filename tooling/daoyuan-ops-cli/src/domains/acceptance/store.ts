import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { blocked, failed } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';
import { portStep } from '@daoyuan/effect-kit/ports';

import { writeJsonAtomically } from '../../kernel/run-directory';
import { WaitTimedOut } from '../../kernel/waiting';


/**
 * An acceptance record, `.daoyuan/acceptance/<id>/record.json`: the explicit
 * candidate, target and suites of one acceptance run, the attempts of each
 * check (with the CLI runs and evidence they reference) and the resources
 * the run created. It only references evidence; remote draft, review and
 * publication state stays authoritative in its own systems.
 */
export const CHECK_STATUSES = ['passed', 'failed', 'blocked', 'skipped', 'not_run'] as const;
export type CheckStatus = typeof CHECK_STATUSES[number];

export const RESOURCE_KINDS = ['workshop-package', 'tavern-fixture', 'auth-file'] as const;
export type ResourceKind = typeof RESOURCE_KINDS[number];

/**
 * `disposable`: created by this run and cleaned through its supported operation.
 * `retained`: created by this run and intentionally kept. `audit`: immutable
 * audit or publication history that is never deleted. `shared`: recorded for
 * visibility only; existing accounts, hosts and releases are never owned.
 */
export const DISPOSITIONS = ['disposable', 'retained', 'audit', 'shared'] as const;
export type Disposition = typeof DISPOSITIONS[number];

const attemptSchema = z.strictObject({
  status: z.enum(CHECK_STATUSES),
  recordedAt: z.iso.datetime(),
  runId: z.string().optional(),
  /** The check has started, but its final outcome has not been recorded yet. */
  pending: z.boolean().optional(),
  evidence: z.array(z.string()).default([]),
  detail: z.string().optional(),
  /** Earlier evidence reused instead of rerun, with its original identity. */
  reused: z.strictObject({ source: z.string(), identity: z.string() }).optional(),
});
export type CheckAttempt = z.infer<typeof attemptSchema>;

const checkSchema = z.strictObject({
  suite: z.string().optional(),
  /** The exact command or test this check runs. */
  command: z.string().optional(),
  /** Written by earlier commands and read by none; local records still carry it. */
  planned: z.boolean().optional(),
  attempts: z.array(attemptSchema).default([]),
});
export type CheckRecord = z.infer<typeof checkSchema>;

const cleanupSchema = z.strictObject({
  status: z.enum(['cleaned', 'failed', 'gone']),
  at: z.iso.datetime(),
  runId: z.string().optional(),
  detail: z.string().optional(),
});

/** Where a recorded resource lives: a deployment target, or this machine. */
export const RESOURCE_TARGETS = [...targetSchema.options, 'local'] as const;

export const resourceSchema = z.strictObject({
  kind: z.enum(RESOURCE_KINDS),
  id: z.string().min(1),
  target: z.enum(RESOURCE_TARGETS),
  disposition: z.enum(DISPOSITIONS),
  /** Kind-specific locator: a package's draft, a fixture manifest, a file path. */
  locator: z.record(z.string(), z.string()).default({}),
  note: z.string().optional(),
  recordedAt: z.iso.datetime(),
  cleanup: cleanupSchema.optional(),
});
export type ResourceRecord = z.infer<typeof resourceSchema>;

export const acceptanceRecordSchema = z.strictObject({
  version: z.literal(1),
  id: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  candidate: z.strictObject({ commit: z.string() }),
  target: targetSchema,
  suites: z.array(z.string()),
  /** Identities observed while the run progressed: active deployments, manifests, fixtures. */
  identities: z.record(z.string(), z.unknown()).default({}),
  /** Observed candidate drift, recorded rather than adopted. */
  drift: z.array(z.strictObject({ at: z.iso.datetime(), detail: z.string() })).default([]),
  checks: z.record(z.string(), checkSchema).default({}),
  resources: z.array(resourceSchema).default([]),
});
export type AcceptanceRecord = z.infer<typeof acceptanceRecordSchema>;

type Environment = Readonly<Record<string, string | undefined>>;

export const acceptanceIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/u)
  .describe('Acceptance run name (lowercase letters, digits, ., _ and -)');

export function acceptanceRoot(repositoryRoot: string, environment: Environment): string {
  return environment.DAOYUAN_ACCEPTANCE_DIR || join(repositoryRoot, '.daoyuan', 'acceptance');
}

export function acceptanceDirectory(repositoryRoot: string, environment: Environment, id: string): string {
  return join(acceptanceRoot(repositoryRoot, environment), acceptanceIdSchema.parse(id));
}

export const readAcceptance = Effect.fn('ops-cli.acceptance.read-acceptance')(function* (repositoryRoot: string, environment: Environment, id: string): Effect.fn.Return<AcceptanceRecord, unknown> {
  const path = join(acceptanceDirectory(repositoryRoot, environment, id), 'record.json');
  const text = yield* portStep(() => readFile(path, 'utf8')).pipe(Effect.mapError((error) => (
    (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? blocked(`No acceptance record ${id}; start it with daoyuan acceptance start`, { missing: ['--acceptance'] })
      : error
  )));
  const parsed = acceptanceRecordSchema.safeParse(yield* Effect.try({ try: () => JSON.parse(text) as unknown, catch: (cause) => cause }));
  if (!parsed.success) return yield* Effect.fail(failed(`Acceptance record ${id} is malformed: ${parsed.error.issues[0]?.message ?? 'invalid'}`));
  return parsed.data;
});

const LOCK_STALE_MS = 60_000;
const LOCK_WAIT_MS = 15_000;
const LOCK_RETRY_MS = 50;

/**
 * Takes the lock file, or reports that another command holds it. A lock older
 * than `LOCK_STALE_MS` (by its modification time) is from a command that died
 * and is removed first. A lock whose age cannot be read is treated as held;
 * `onUnreadable` keeps the reason for the timeout's cause.
 */
const tryTakeLock = Effect.fn('ops-cli.acceptance.try-take-lock')(function* (lock: string, onUnreadable: (error: unknown) => void): Effect.fn.Return<boolean, unknown> {
  const handle = yield* portStep(() => open(lock, 'wx', 0o600)).pipe(
    // Another command holds the lock: the caller reads its age next.
    Effect.catchIf((error) => (error as NodeJS.ErrnoException).code === 'EEXIST', () => Effect.succeed(undefined)),
  );
  if (handle) {
    yield* Effect.gen(function* () {
      yield* portStep(() => handle.writeFile(`${process.pid} ${randomBytes(4).toString('hex')}\n`));
      yield* portStep(() => handle.close());
    }).pipe(
      // A lock this command cannot finish writing must not block the next one; the write's own failure stays the one reported.
      Effect.onError(() => portStep(() => rm(lock, { force: true })).pipe(Effect.ignore)),
    );
    return true;
  }
  const held = yield* portStep(() => stat(lock)).pipe(Effect.catch((error) => Effect.sync(() => {
    onUnreadable(error);
    return undefined;
  })));
  if (held && Date.now() - held.mtimeMs > LOCK_STALE_MS) {
    yield* portStep(() => rm(lock, { force: true }));
    return yield* tryTakeLock(lock, onUnreadable);
  }
  return false;
});

/**
 * One writer at a time per record, so concurrent commands never lose each
 * other's attempts. The lock is a resource: it is taken without interruption
 * (waiting up to `LOCK_WAIT_MS`) and released whatever ends the action.
 */
function withLock<T>(directory: string, action: Effect.Effect<T, unknown>): Effect.Effect<T, unknown> {
  const lock = join(directory, 'record.lock');
  let unreadable: unknown;
  const take = Effect.suspend(() => tryTakeLock(lock, (error) => { unreadable = error; })).pipe(
    Effect.repeat(Schedule.spaced(LOCK_RETRY_MS).pipe(
      Schedule.setInputType<boolean>(),
      Schedule.while(({ input, elapsed }) => !input && elapsed < LOCK_WAIT_MS),
      Schedule.passthrough,
    )),
    Effect.flatMap((taken) => {
      if (taken) return Effect.void;
      const message = `Acceptance record ${directory} is locked by another command`;
      return Effect.fail(failed(message, {
        cause: new WaitTimedOut({
          waitedFor: `the lock on ${directory}`,
          timeoutMs: LOCK_WAIT_MS,
          message,
          ...(unreadable === undefined ? {} : { cause: unreadable }),
        }),
      }));
    }),
  );
  return Effect.acquireUseRelease(
    take,
    () => action,
    () => Effect.promise(() => rm(lock, { force: true })),
  ).pipe(Effect.withSpan('ops-cli.acceptance.with-lock'));
}

/**
 * Reads, changes and atomically rewrites a record under its lock. `create`
 * builds the first record when none exists; otherwise a missing one blocks.
 * The write is not bound to the operation's signal: after a deadline it is how
 * the outcome still gets recorded during the grace period.
 */
export const updateAcceptance = Effect.fn('ops-cli.acceptance.update-acceptance')(function* (
  repositoryRoot: string,
  environment: Environment,
  id: string,
  change: (record: AcceptanceRecord | null) => AcceptanceRecord,
  options: Readonly<{ now?: () => Date }> = {},
): Effect.fn.Return<AcceptanceRecord, unknown> {
  const now = options.now ?? (() => new Date());
  const directory = acceptanceDirectory(repositoryRoot, environment, id);
  yield* portStep(() => mkdir(directory, { recursive: true, mode: 0o700 }));
  return yield* withLock(directory, Effect.gen(function* () {
    const current = yield* readAcceptance(repositoryRoot, environment, id).pipe(
      // A missing record is where `create` starts; `change` receives null for it.
      Effect.catchIf((error) => (error as { status?: string }).status === 'blocked', () => Effect.succeed(null)),
    );
    const next = acceptanceRecordSchema.parse({ ...change(current), updatedAt: now().toISOString() });
    yield* writeJsonAtomically(join(directory, 'record.json'), next);
    return next;
  }));
});

/** Whether two spellings, either of which may be abbreviated, name the same candidate commit. */
export function sameCandidate(recorded: string, requested: string): boolean {
  const [left, right] = [recorded.toLowerCase(), requested.toLowerCase()];
  return left.startsWith(right) || right.startsWith(left);
}

/** Adds one attempt to a check, creating the check when it was not planned. */
export function withAttempt(record: AcceptanceRecord, name: string, attempt: CheckAttempt, extra: Partial<CheckRecord> = {}): AcceptanceRecord {
  const check = record.checks[name] ?? { attempts: [] };
  return { ...record, checks: { ...record.checks, [name]: { ...check, ...extra, attempts: [...check.attempts, attempt] } } };
}

export function resourceKey(resource: Pick<ResourceRecord, 'kind' | 'id'>): string {
  return `${resource.kind}:${resource.id}`;
}
