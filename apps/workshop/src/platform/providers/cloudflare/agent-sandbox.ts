import 'server-only';

import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { validate as isUuid } from 'uuid';

import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import {
  AGENT_COMMAND_OUTPUT_MAX_BYTES,
  AGENT_ANALYSIS_ROOTS,
  AGENT_DOCUMENT_PAGE_BYTES,
  AGENT_SANDBOX_SDK_ROOT,
  type AgentDocumentRequest,
  type AgentSandbox,
  agentSandboxCommandLimits,
  agentSandboxOutboundAllowed,
  type AgentSandboxCommand,
  type AgentSandboxCommandResult,
} from '@daoyuan/agent-runtime/sandbox';
import { SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES } from '@daoyuan/script-review/domain/agent-settings';
import { WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES } from '@daoyuan/wiki-authoring/agent/settings';

import { workshopEntrypoint } from './observed-entry';

// Both identities are deployed: Script Review uses its attempt UUID, Wiki uses <run UUID>-<lane>.
function checkoutPolicy(attemptId: string) {
  return isUuid(attemptId)
    ? {
        idleMs: SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES * 60_000,
        telemetry: { event: 'script_review.sandbox_outbound', attemptId },
      }
    : {
        idleMs: WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES * 60_000,
        telemetry: { event: 'wiki.sandbox_outbound', laneId: attemptId },
      };
}

/** The image built from `containers/script-review`, named in each environment's container. */
const IMAGE = 'script-review';
// Only the owner of files the runner creates: under the `durable_object`
// scheduling policy every process keeps root's capabilities, so isolation
// rests on the per-stage container and its disabled internet access.
export const SANDBOX_USER = '1000:1000';
const BOOTSTRAP_TIMEOUT_MS = 4 * 60_000;
const SETUP_TIMEOUT_MS = 60_000;
/** How long past its own deadline a command may outlive `timeout`, which sends SIGKILL 5 seconds after SIGTERM. */
const COMMAND_KILL_MARGIN_MS = 10_000;
/** The exit status of `timeout` when its deadline passed. */
const TIMEOUT_EXIT_CODE = 124;
const ROOT_USER = '0:0';
/** The certificate of the HTTPS intercept, which appears once it is registered. */
const INTERCEPT_CA = '/etc/cloudflare/certs/cloudflare-containers-ca.crt';
/** Trusts the intercept's certificate and hands the workspace to the runner's user. */
const PREPARE_CONTAINER = `set -e
for attempt in $(seq 1 20); do [ -s ${INTERCEPT_CA} ] && break; sleep 0.5; done
[ -s ${INTERCEPT_CA} ]
cp ${INTERCEPT_CA} /usr/local/share/ca-certificates/cloudflare-containers.crt
update-ca-certificates
mkdir -p ${AGENT_SANDBOX_SDK_ROOT} ${AGENT_ANALYSIS_ROOTS.join(' ')} /workspace/home
chown -R ${SANDBOX_USER} /workspace
`;
/** Everything an Agent's command sees of its environment; no binding or secret reaches it. */
const COMMAND_ENV = Object.freeze({
  PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  HOME: '/workspace/home',
  NODE_EXTRA_CA_CERTS: INTERCEPT_CA,
  CI: 'true',
});

type ProcessOptions = Readonly<{
  cwd: string;
  env?: Readonly<Record<string, string>>;
  user: string;
  stdin?: ReadableStream;
  timeoutMs: number;
}>;

type ProcessResult = Exclude<AgentSandboxCommandResult, { kind: 'stopped' }>;

/** How long reading continues after the process exited, for a child it left holding the pipe. */
const EXIT_GRACE_MS = 1_000;

/** The container runtime failed a process before it produced its result. */
export class SandboxProcessFailed extends Data.TaggedError('SandboxProcessFailed')<{
  readonly reason: 'exec_rejected' | 'output_missing' | 'output_read_failed' | 'exit_unknown';
  readonly cause?: unknown;
}> {}

/** A setup process that must succeed did not: `step` names it. */
class SandboxSetupFailed extends Data.TaggedError('SandboxSetupFailed')<{
  readonly reason: 'exited' | 'timed_out';
  readonly step: string;
  readonly exitCode?: number;
  readonly message: string;
}> {}

type DocumentOperation = 'document_read' | 'document_search';

/** A fixed document operation ended without a usable answer. */
class SandboxDocumentOperationFailed extends Data.TaggedError('SandboxDocumentOperationFailed')<{
  readonly stage: DocumentOperation;
  readonly reason: 'exited' | 'timed_out' | 'output_truncated';
  readonly exitCode?: number;
}> {}

/** The sandbox cannot run: its image, archive or container is gone. */
class SandboxUnavailable extends Data.TaggedError('SandboxUnavailable')<{
  readonly reason: 'image_not_configured' | 'archive_missing' | 'container_stopped';
  readonly revision?: string;
}> {}

/** Stops reading; a reader the platform already closed has nothing to cancel. */
function stopReading(reader: ReadableStreamDefaultReader<Uint8Array>): Effect.Effect<void> {
  return portStep(() => reader.cancel()).pipe(
    // A reader the platform already closed has nothing to cancel; the command's own outcome is reported.
    Effect.ignore,
  );
}

/** Keeps the first bytes of a process's output and drains the rest, so a noisy command cannot exhaust this object. */
function collectOutput(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Effect.Effect<Readonly<{ output: string; truncated: boolean }>, SandboxProcessFailed> {
  return Effect.gen(function* () {
    const decoder = new TextDecoder();
    let output = '';
    let remaining = AGENT_COMMAND_OUTPUT_MAX_BYTES;
    let truncated = false;
    for (;;) {
      const { done, value } = yield* Effect.tryPromise({
        try: () => reader.read(),
        catch: (cause) => new SandboxProcessFailed({ reason: 'output_read_failed', cause }),
      });
      if (done) return { output: output + decoder.decode(), truncated };
      if (value.length > remaining) truncated = true;
      if (remaining > 0) {
        output += decoder.decode(value.subarray(0, remaining), { stream: true });
        remaining -= Math.min(value.length, remaining);
      }
    }
  });
}

/** Starts the image with internet access disabled; only an outbound intercept can let a request out. */
export function startWorkshopSandboxContainer(container: Container): void {
  const image = container.images[IMAGE];
  if (image === undefined) throw new SandboxUnavailable({ reason: 'image_not_configured' });
  container.start({ image, instance: 'standard-1', enableInternet: false, entrypoint: ['sleep', 'infinity'] });
}

/**
 * Runs a process to its exit or deadline, killing it past the deadline. The
 * process's reader and its deadline are held in one scope, so neither outlives
 * the run. The abort that kills the process is sent only before it exited:
 * aborting after the exit raises an uncaught error in this object.
 */
function runProcess(
  container: Container,
  argv: string[],
  options: ProcessOptions,
): Effect.Effect<ProcessResult, SandboxProcessFailed> {
  const controller = new AbortController();
  const run = Effect.gen(function* () {
    const child = yield* Effect.tryPromise({
      try: () => container.exec(argv, {
        cwd: options.cwd,
        env: { ...options.env },
        user: options.user,
        ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
        stdout: 'pipe',
        stderr: 'combined',
        signal: controller.signal,
      }),
      catch: (cause) => new SandboxProcessFailed({ reason: 'exec_rejected', cause }),
    });
    const stdout = child.stdout;
    if (stdout === null) return yield* new SandboxProcessFailed({ reason: 'output_missing' });
    const reader = yield* Effect.acquireRelease(
      Effect.sync(() => (stdout as ReadableStream<Uint8Array>).getReader()),
      stopReading,
    );
    // An exit code the runtime cannot report still ends the wait for the exit.
    const exited = portStep(() => child.exitCode).pipe(Effect.match({
      onFailure: () => 'exited' as const,
      onSuccess: () => 'exited' as const,
    }));
    yield* Effect.forkScoped(Effect.raceFirst(
      exited,
      Effect.sleep(options.timeoutMs).pipe(Effect.as('deadline' as const)),
    ).pipe(Effect.flatMap((ended) => (ended === 'deadline'
      ? Effect.sync(() => controller.abort()).pipe(Effect.andThen(stopReading(reader)))
      : Effect.sleep(EXIT_GRACE_MS).pipe(Effect.andThen(stopReading(reader)))))));
    const collected = yield* collectOutput(reader);
    if (controller.signal.aborted) return { kind: 'timed_out', ...collected } as const;
    const exitCode = yield* Effect.tryPromise({
      try: () => child.exitCode,
      catch: (cause) => new SandboxProcessFailed({ reason: 'exit_unknown', cause }),
    });
    return { kind: 'exited', exitCode, ...collected } as const;
  });
  return Effect.scoped(run).pipe(Effect.catchTag('SandboxProcessFailed', (failure) => (
    // The killed process's runtime may fail its exec or its output instead of answering.
    controller.signal.aborted
      ? Effect.succeed({ kind: 'timed_out', output: '', truncated: false } as const)
      : Effect.fail(failure)
  )));
}

/** A setup process that must succeed; anything else fails, so the preparing step retries. */
function runSetupProcess(
  container: Container,
  step: string,
  argv: string[],
  options: ProcessOptions,
): Effect.Effect<void, SandboxProcessFailed | SandboxSetupFailed> {
  return runProcess(container, argv, options).pipe(Effect.flatMap((result) => {
    if (result.kind === 'exited' && result.exitCode === 0) return Effect.void;
    const outcome = result.kind === 'exited' ? `exited with ${result.exitCode}` : 'timed out';
    return Effect.fail(new SandboxSetupFailed({
      reason: result.kind,
      step,
      ...(result.kind === 'exited' ? { exitCode: result.exitCode } : {}),
      message: `The sandbox's ${step} ${outcome}: ${result.output.slice(-1000)}`,
    }));
  }));
}

/**
 * Every HTTP and HTTPS request from an Agent's sandbox passes here: it is logged
 * and allowed only by the published SDK's list. Started with its internet access
 * disabled, the container has no other way out.
 */
class WorkshopScriptReviewOutboundBase extends WorkerEntrypoint<
  CloudflareEnv,
  Readonly<{ attemptId: string; allow: readonly string[] }>
> {
  override fetch(request: Request): Promise<Response> {
    const { attemptId, allow } = this.ctx.props;
    return runPromise(Effect.gen(function* () {
      const allowed = agentSandboxOutboundAllowed(request, allow);
      const { hostname, pathname } = new URL(request.url);
      console.info(JSON.stringify({
        ...checkoutPolicy(attemptId).telemetry,
        method: request.method,
        host: hostname,
        path: pathname.slice(0, 512),
        allowed,
      }));
      if (!allowed) return new Response('The sandbox may not make this request\n', { status: 403 });
      // A redirect comes back to the container, whose next request passes this check itself.
      return yield* portStep(() => fetch(request, { redirect: 'manual' }));
    }));
  }
}

/** Each intercepted request is an invocation of its own, listed without a start record. */
export const WorkshopScriptReviewOutbound = workshopEntrypoint(WorkshopScriptReviewOutboundBase, {
  label: 'script_review_outbound',
  subsystem: 'script_review',
});
export type WorkshopScriptReviewOutbound = WorkshopScriptReviewOutboundBase;

// The deployed class also serves Script Review's separate, offline tool stages.
export class WorkshopAgentSandbox extends DurableObject<CloudflareEnv> {
  /** Runs the sandbox's deadlines; tests construct the object with a virtual clock. */
  protected readonly runner: EffectRunner;

  // Cloudflare clears the idle timeout on an object restart even when its container survives.
  constructor(
    ctx: DurableObjectState,
    env: CloudflareEnv,
    { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {},
  ) {
    super(ctx, env);
    this.runner = runner;
    const container = ctx.container;
    const name = ctx.id.name;
    if (container?.running && name?.endsWith('/agent')) {
      const attemptId = name.slice(0, -'/agent'.length);
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(checkoutPolicy(attemptId).idleMs));
    }
  }

  release(): Promise<void> {
    return this.runEffect(Effect.gen({ self: this }, function* () {
      const container = this.ctx.container;
      if (container?.running) yield* portStep(() => container.destroy());
    }));
  }

  /**
   * Starts an Agent's sandbox from nothing, with its outbound requests passing
   * through the allowlist and the published SDK commit unpacked from its
   * archive. `false` without a container runtime, as in local development
   * without Docker.
   */
  startCheckout(input: Parameters<AgentSandbox['startCheckout']>[0]): Promise<boolean> {
    return this.runEffect(Effect.gen({ self: this }, function* () {
      const container = this.ctx.container;
      if (container === undefined) return false;
      // A retried step starts over, so a failed earlier setup leaves nothing behind.
      if (container.running) yield* portStep(() => container.destroy());
      startWorkshopSandboxContainer(container);
      yield* portStep(() => container.setInactivityTimeout(checkoutPolicy(input.attemptId).idleMs));
      const outbound = this.ctx.exports.WorkshopScriptReviewOutbound({
        props: { attemptId: input.attemptId, allow: input.allow },
      });
      yield* portStep(() => container.interceptAllOutboundHttp(outbound));
      yield* portStep(() => container.interceptOutboundHttps('*', outbound));
      yield* runSetupProcess(container, 'preparation', ['sh', '-c', PREPARE_CONTAINER], {
        cwd: '/',
        user: ROOT_USER,
        timeoutMs: SETUP_TIMEOUT_MS,
      });
      const archive = yield* portStep(() => this.env.WORKSHOP_PRIVATE_OBJECTS.get(input.archiveKey));
      if (archive === null) return yield* new SandboxUnavailable({ reason: 'archive_missing', revision: input.revision });
      yield* runSetupProcess(container, 'unpacking', ['tar', '-xzf', '-', '--no-same-owner', '-C', AGENT_SANDBOX_SDK_ROOT], {
        cwd: '/',
        user: SANDBOX_USER,
        stdin: archive.body,
        timeoutMs: SETUP_TIMEOUT_MS,
      });
      return true;
    }));
  }

  /** Writes one file of the materials' copy. The path was validated by the Agent. */
  writeMaterial(path: string, content: string): Promise<void> {
    return this.runEffect(Effect.suspend(() => runSetupProcess(
      this.runningAgentContainer(),
      'materials',
      ['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path],
      {
        cwd: '/',
        user: SANDBOX_USER,
        stdin: new Blob([content]).stream(),
        timeoutMs: SETUP_TIMEOUT_MS,
      },
    )));
  }

  /** Runs the SDK's own setup, which installs its tools. */
  bootstrapCheckout(): Promise<void> {
    return this.runEffect(Effect.suspend(() => runSetupProcess(this.runningAgentContainer(), 'bootstrap', ['bash', 'scripts/bootstrap.sh'], {
      cwd: AGENT_SANDBOX_SDK_ROOT,
      env: COMMAND_ENV,
      user: SANDBOX_USER,
      timeoutMs: BOOTSTRAP_TIMEOUT_MS,
    })));
  }

  /** Fixed read-only operations. All caller data is passed as argv, never interpreted as shell code. */
  private documentOperation(stage: DocumentOperation, script: string, root: string, path: string, ...args: string[]): Effect.Effect<string | null, unknown> {
    return Effect.gen({ self: this }, function* () {
      const allowedRoots: readonly string[] = [AGENT_SANDBOX_SDK_ROOT, ...AGENT_ANALYSIS_ROOTS];
      if (!allowedRoots.includes(root)) return null;
      const resolve = 'file=$(realpath -e -- "$2") || exit 44\n'
        + 'case "$file" in "$1"|"$1"/*) ;; *) exit 44 ;; esac\n';
      const result = yield* runProcess(this.runningAgentContainer(),
        ['bash', '-c', resolve + script, 'document', root, path, ...args], {
          cwd: '/', env: COMMAND_ENV, user: SANDBOX_USER, timeoutMs: SETUP_TIMEOUT_MS,
        });
      if (result.kind === 'exited' && result.exitCode === 44) return null;
      if (result.kind !== 'exited') return yield* new SandboxDocumentOperationFailed({ stage, reason: 'timed_out' });
      if (result.exitCode !== 0) return yield* new SandboxDocumentOperationFailed({ stage, reason: 'exited', exitCode: result.exitCode });
      if (result.truncated) return yield* new SandboxDocumentOperationFailed({ stage, reason: 'output_truncated' });
      return result.output;
    });
  }

  readDocumentBytes({ root, path, offset, startLine }: AgentDocumentRequest): Promise<{ offset: number; bytes: Uint8Array } | null> {
    return this.runEffect(Effect.gen({ self: this }, function* () {
      if (!Number.isSafeInteger(offset) || offset < 0
        || (startLine !== undefined && (!Number.isSafeInteger(startLine) || startLine < 1))) {
        return yield* Effect.fail(new RangeError('Invalid document position'));
      }
      const output = yield* this.documentOperation(
        'document_read',
        'set -eo pipefail\n[ -f "$file" ] || exit 44\n'
          + 'start=$3\nif [ -n "$4" ]; then start=$(head -n "$4" -- "$file" | wc -c); fi\n'
          + 'printf "%s\\n" "$start"\ndd if="$file" iflag=skip_bytes,count_bytes skip="$start" count="$5" status=none | base64 -w0',
        root, path, String(offset), startLine === undefined ? '' : String(startLine - 1), String(AGENT_DOCUMENT_PAGE_BYTES + 1),
      );
      if (output === null) return null;
      const split = output.indexOf('\n');
      return {
        offset: Number(output.slice(0, split)),
        bytes: Uint8Array.from(atob(output.slice(split + 1)), (char) => char.charCodeAt(0)),
      };
    }));
  }

  searchSdkDocuments(directory: string, query: string): Promise<string[]> {
    return this.runEffect(this.documentOperation(
      'document_search',
      '[ -d "$file" ] || exit 44\n'
        + 'rg --null --files-with-matches --fixed-strings --ignore-case --sort path -e "$3" -- "$file" | head -z -n 30\n'
        + 'case ${PIPESTATUS[0]} in 0|1|141) exit 0 ;; *) exit 1 ;; esac',
      AGENT_SANDBOX_SDK_ROOT, directory, query,
    ).pipe(Effect.map((output) => output?.split('\0').filter(Boolean) ?? [])));
  }

  /** Runs one of the Agent's commands. A stopped container stays stopped: its files are gone. */
  runCommand(command: AgentSandboxCommand): Promise<AgentSandboxCommandResult> {
    return this.runEffect(Effect.gen({ self: this }, function* () {
      const container = this.ctx.container;
      if (!container?.running) {
        return {
          kind: 'stopped',
          message: 'The sandbox has stopped. Its scratch files will not come back. The immutable Agent workspace is still readable.',
        } as const;
      }
      const { cwd, timeoutMs } = agentSandboxCommandLimits(command);
      // `timeout` signals the command's whole process group, where killing bash alone
      // would leave its children running. The abort is only a backstop.
      const argv = ['timeout', '--kill-after=5s', `${timeoutMs / 1000}s`, 'bash', '-c', command.command];
      const result = yield* runProcess(container, argv, {
        cwd,
        env: COMMAND_ENV,
        user: SANDBOX_USER,
        timeoutMs: timeoutMs + COMMAND_KILL_MARGIN_MS,
      });
      return result.kind === 'exited' && result.exitCode === TIMEOUT_EXIT_CODE
        ? { kind: 'timed_out', output: result.output, truncated: result.truncated } as const
        : result;
    }));
  }

  /** The current checkout; a stopped container has lost its files. */
  private runningAgentContainer(): Container {
    const container = this.ctx.container;
    if (!container?.running) throw new SandboxUnavailable({ reason: 'container_stopped' });
    return container;
  }

  /** Runs a process Effect on this object's clock; it rejects with the failure as raised. */
  protected runEffect<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
    return runPromise(effect, { runner: this.runner });
  }
}
