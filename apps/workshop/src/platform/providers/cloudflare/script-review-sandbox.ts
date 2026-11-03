import 'server-only';

import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

import { SCRIPT_REVIEW_SDK_ARCHIVE } from '@daoyuan/script-review/domain/references';
import {
  SCRIPT_REVIEW_MATERIALS_ROOT,
  SCRIPT_REVIEW_SANDBOX_SDK_ROOT,
  scriptReviewRunnerJobCodec,
  scriptReviewSandboxCommandLimits,
  scriptReviewSandboxOutboundAllowed,
  type ScriptReviewRunnerJob,
  type ScriptReviewSandbox,
  type ScriptReviewSandboxCommand,
  type ScriptReviewSandboxCommandResult,
  type ScriptReviewSandboxResult,
} from '@daoyuan/script-review/workflow/sandbox';
import type {
  ScriptReviewStageInput,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/workflow/stages';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import { scriptReviewSdkObjectKey } from './script-review-references';

/** The image built from `containers/script-review`, named in each environment's container. */
const IMAGE = 'script-review';
/** The runner that image installs. */
const RUNNER = ['node', '--max-old-space-size=3072', '/opt/script-review/runner.ts'];
// Only the owner of files the runner creates: under the `durable_object`
// scheduling policy every process keeps root's capabilities, so isolation
// rests on the per-stage container and its disabled internet access.
const RUNNER_USER = '1000:1000';
/** A container whose stage run never released it stops this long after its last job. */
const INACTIVITY_TIMEOUT_MS = 5 * 60_000;

/** Long enough for a model to think between commands: the core waits at most 30 minutes for a turn. */
const AGENT_INACTIVITY_TIMEOUT_MS = 30 * 60_000;
const BOOTSTRAP_TIMEOUT_MS = 4 * 60_000;
const SETUP_TIMEOUT_MS = 60_000;
/** Each command's output joins the model's context, so a few verbose ones must not overflow it. */
const COMMAND_OUTPUT_MAX_BYTES = 32 * 1024;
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
mkdir -p ${SCRIPT_REVIEW_SANDBOX_SDK_ROOT} ${SCRIPT_REVIEW_MATERIALS_ROOT} /workspace/home
chown -R ${RUNNER_USER} /workspace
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

type ProcessResult = Exclude<ScriptReviewSandboxCommandResult, { kind: 'stopped' }>;

/** Keeps the first bytes of a process's output and drains the rest, so a noisy command cannot exhaust this object. */
async function collectOutput(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<Readonly<{ output: string; truncated: boolean }>> {
  const decoder = new TextDecoder();
  let output = '';
  let remaining = COMMAND_OUTPUT_MAX_BYTES;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { output: output + decoder.decode(), truncated };
    if (value.length > remaining) truncated = true;
    if (remaining > 0) {
      output += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= Math.min(value.length, remaining);
    }
  }
}

/** Starts the image with internet access disabled; only an outbound intercept can let a request out. */
function startContainer(container: Container): void {
  const image = container.images[IMAGE];
  if (image === undefined) throw new Error('The Script Review Sandbox image is not configured');
  container.start({ image, instance: 'standard-1', enableInternet: false, entrypoint: ['sleep', 'infinity'] });
}

/** Runs a process to its exit or deadline, killing it past the deadline. */
async function runProcess(container: Container, argv: string[], options: ProcessOptions): Promise<ProcessResult> {
  const controller = new AbortController();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let grace: ReturnType<typeof setTimeout> | undefined;
  try {
    const child = await container.exec(argv, {
      cwd: options.cwd,
      env: { ...options.env },
      user: options.user,
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
      stdout: 'pipe',
      stderr: 'combined',
      signal: controller.signal,
    });
    if (child.stdout === null) throw new Error('The Script Review Sandbox process has no output');
    const reader = child.stdout.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const stopReading = () => void reader.cancel().catch(() => undefined);
    deadline = setTimeout(() => {
      controller.abort();
      stopReading();
    }, options.timeoutMs);
    // As in `run`, aborting after the exit would raise an uncaught error. A child
    // left in the background can keep the pipe open, so reading stops shortly after.
    const exited = () => {
      clearTimeout(deadline);
      grace = setTimeout(stopReading, 1000);
    };
    void child.exitCode.then(exited, exited);
    const collected = await collectOutput(reader);
    if (controller.signal.aborted) return { kind: 'timed_out', ...collected };
    return { kind: 'exited', exitCode: await child.exitCode, ...collected };
  } catch (error) {
    if (controller.signal.aborted) return { kind: 'timed_out', output: '', truncated: false };
    throw error;
  } finally {
    clearTimeout(deadline);
    clearTimeout(grace);
  }
}

/** A setup process that must succeed; anything else throws, so the preparing step retries. */
async function runSetupProcess(
  container: Container,
  name: string,
  argv: string[],
  options: ProcessOptions,
): Promise<void> {
  const result = await runProcess(container, argv, options);
  if (result.kind === 'exited' && result.exitCode === 0) return;
  const outcome = result.kind === 'exited' ? `exited with ${result.exitCode}` : 'timed out';
  throw new Error(`The review sandbox's ${name} ${outcome}: ${result.output.slice(-1000)}`);
}

/**
 * Every HTTP and HTTPS request from an Agent's sandbox passes here: it is logged
 * and allowed only by the published SDK's list. Started with its internet access
 * disabled, the container has no other way out.
 */
export class WorkshopScriptReviewOutbound extends WorkerEntrypoint<
  CloudflareEnv,
  Readonly<{ attemptId: string; allow: readonly string[] }>
> {
  override async fetch(request: Request): Promise<Response> {
    const { attemptId, allow } = this.ctx.props;
    const allowed = scriptReviewSandboxOutboundAllowed(request, allow);
    const { hostname, pathname } = new URL(request.url);
    console.info(JSON.stringify({
      event: 'script_review.sandbox_outbound',
      attemptId,
      method: request.method,
      host: hostname,
      path: pathname.slice(0, 512),
      allowed,
    }));
    if (!allowed) return new Response('The review sandbox may not make this request\n', { status: 403 });
    // A redirect comes back to the container, whose next request passes this check itself.
    return fetch(request, { redirect: 'manual' });
  }
}

/**
 * One analysis stage run's Sandbox: a container with internet access disabled
 * that receives each job on stdin and holds no state between jobs. It starts
 * on the first job, and the stage destroys it once its results are captured.
 */
export class WorkshopScriptReviewSandbox extends DurableObject<CloudflareEnv> {
  async run(job: ScriptReviewRunnerJob, timeoutMs: number): Promise<ScriptReviewSandboxResult> {
    const container = this.ctx.container;
    // Local development runs without Docker unless it opts into containers.
    if (container === undefined) return { kind: 'unavailable' };
    if (!container.running) startContainer(container);
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    // Aborting kills the runner, so a slow tool ends as a timeout rather than a
    // hung step. Aborting after the process exited would raise an uncaught
    // error in this object, so the deadline stops as soon as it exits.
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const runner = await container.exec(RUNNER, {
        stdin: new Blob([scriptReviewRunnerJobCodec.encodeJson(job)]).stream(),
        stderr: 'ignore',
        cwd: '/tmp',
        env: {},
        user: RUNNER_USER,
        signal: controller.signal,
      });
      // The deadline starts once the process runs, after any container start.
      deadline = setTimeout(() => controller.abort(), timeoutMs);
      void runner.exitCode.then(() => clearTimeout(deadline), () => clearTimeout(deadline));
      const output = await runner.output();
      if (controller.signal.aborted) return { kind: 'timed_out' };
      return { kind: 'exited', exitCode: output.exitCode, stdout: new TextDecoder().decode(output.stdout) };
    } catch (error) {
      if (controller.signal.aborted) return { kind: 'timed_out' };
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }

  async release(): Promise<void> {
    const container = this.ctx.container;
    if (container?.running) await container.destroy();
  }

  /**
   * Starts the Agent's sandbox from nothing, with its outbound requests passing
   * through the allowlist and the published SDK unpacked. `false` without a
   * container runtime, as in local development without Docker.
   */
  async startCheckout(input: Readonly<{
    attemptId: string;
    revision: string;
    allow: readonly string[];
  }>): Promise<boolean> {
    const container = this.ctx.container;
    if (container === undefined) return false;
    // A retried step starts over, so a failed earlier setup leaves nothing behind.
    if (container.running) await container.destroy();
    startContainer(container);
    await container.setInactivityTimeout(AGENT_INACTIVITY_TIMEOUT_MS);
    const outbound = this.ctx.exports.WorkshopScriptReviewOutbound({
      props: { attemptId: input.attemptId, allow: input.allow },
    });
    await container.interceptAllOutboundHttp(outbound);
    await container.interceptOutboundHttps('*', outbound);
    await runSetupProcess(container, 'preparation', ['sh', '-c', PREPARE_CONTAINER], {
      cwd: '/',
      user: ROOT_USER,
      timeoutMs: SETUP_TIMEOUT_MS,
    });
    const archive = await this.env.WORKSHOP_PRIVATE_OBJECTS.get(
      scriptReviewSdkObjectKey(input.revision, SCRIPT_REVIEW_SDK_ARCHIVE),
    );
    if (archive === null) throw new Error(`The review SDK archive of ${input.revision} is missing`);
    await runSetupProcess(container, 'unpacking', ['tar', '-xzf', '-', '--no-same-owner', '-C', SCRIPT_REVIEW_SANDBOX_SDK_ROOT], {
      cwd: '/',
      user: RUNNER_USER,
      stdin: archive.body,
      timeoutMs: SETUP_TIMEOUT_MS,
    });
    return true;
  }

  /** Writes one file of the materials' copy. The path was validated by the Agent. */
  async writeMaterial(path: string, content: string): Promise<void> {
    const container = await this.runningAgentContainer();
    await runSetupProcess(container, 'materials', ['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path], {
      cwd: '/',
      user: RUNNER_USER,
      stdin: new Blob([content]).stream(),
      timeoutMs: SETUP_TIMEOUT_MS,
    });
  }

  /** Runs the SDK's own setup, which installs its tools. */
  async bootstrapCheckout(): Promise<void> {
    await runSetupProcess(await this.runningAgentContainer(), 'bootstrap', ['bash', 'scripts/bootstrap.sh'], {
      cwd: SCRIPT_REVIEW_SANDBOX_SDK_ROOT,
      env: COMMAND_ENV,
      user: RUNNER_USER,
      timeoutMs: BOOTSTRAP_TIMEOUT_MS,
    });
  }

  /** Runs one of the Agent's commands. A stopped container stays stopped: its files are gone. */
  async runCommand(command: ScriptReviewSandboxCommand): Promise<ScriptReviewSandboxCommandResult> {
    const container = this.ctx.container;
    if (!container?.running) {
      return {
        kind: 'stopped',
        message: 'Your sandbox stopped and its files are gone. It will not come back: continue with read, ls, find and grep.',
      };
    }
    // This object can restart while its container runs, which clears the timeout.
    await container.setInactivityTimeout(AGENT_INACTIVITY_TIMEOUT_MS);
    const { cwd, timeoutMs } = scriptReviewSandboxCommandLimits(command);
    // `timeout` signals the command's whole process group, where killing bash alone
    // would leave its children running. The abort is only a backstop.
    const argv = ['timeout', '--kill-after=5s', `${timeoutMs / 1000}s`, 'bash', '-c', command.command];
    const result = await runProcess(container, argv, {
      cwd,
      env: COMMAND_ENV,
      user: RUNNER_USER,
      timeoutMs: timeoutMs + COMMAND_KILL_MARGIN_MS,
    });
    return result.kind === 'exited' && result.exitCode === TIMEOUT_EXIT_CODE
      ? { kind: 'timed_out', output: result.output, truncated: result.truncated }
      : result;
  }

  /** The Agent's container during its setup, with the timeout a restart of this object would have cleared. */
  private async runningAgentContainer(): Promise<Container> {
    const container = this.ctx.container;
    if (!container?.running) throw new Error('The review sandbox stopped while it was being prepared');
    await container.setInactivityTimeout(AGENT_INACTIVITY_TIMEOUT_MS);
    return container;
  }
}

/**
 * The Sandbox of one stage run. A retried step reuses the run's instance; a
 * failed release is reported, and the inactivity timeout still stops it.
 */
export function openWorkshopScriptReviewSandbox(
  namespace: DurableObjectNamespace<WorkshopScriptReviewSandbox>,
  input: ScriptReviewStageInput,
  stage: ScriptReviewToolStage,
  workflowRunId: string,
): ScriptReviewSandbox {
  const sandbox = namespace.getByName(`${input.attemptId}/${stage}`);
  return Object.freeze({
    run: (job: ScriptReviewRunnerJob, timeoutMs: number) => sandbox.run(job, timeoutMs),
    async release() {
      try {
        await sandbox.release();
      } catch (error) {
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'workflow',
          subsystem: 'script_review',
          operation: 'release_script_review_sandbox',
          actionId: input.attemptId,
          executionId: workflowRunId,
          workItemId: input.submissionId,
          errorProjection: { kind: 'ScriptReviewSandboxError', phase: stage },
        });
      }
    },
  });
}
