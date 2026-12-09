import 'server-only';

import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { validate as isUuid } from 'uuid';

import {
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
export function startWorkshopSandboxContainer(container: Container): void {
  const image = container.images[IMAGE];
  if (image === undefined) throw new Error('The Workshop sandbox image is not configured');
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
    if (child.stdout === null) throw new Error('The sandbox process has no output');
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
  throw new Error(`The sandbox's ${name} ${outcome}: ${result.output.slice(-1000)}`);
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
  override async fetch(request: Request): Promise<Response> {
    const { attemptId, allow } = this.ctx.props;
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
    return fetch(request, { redirect: 'manual' });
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
  // Cloudflare clears the idle timeout on an object restart even when its container survives.
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env);
    const container = ctx.container;
    const name = ctx.id.name;
    if (container?.running && name?.endsWith('/agent')) {
      const attemptId = name.slice(0, -'/agent'.length);
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(checkoutPolicy(attemptId).idleMs));
    }
  }

  async release(): Promise<void> {
    const container = this.ctx.container;
    if (container?.running) await container.destroy();
  }

  /**
   * Starts an Agent's sandbox from nothing, with its outbound requests passing
   * through the allowlist and the published SDK commit unpacked from its
   * archive. `false` without a container runtime, as in local development
   * without Docker.
   */
  async startCheckout(input: Parameters<AgentSandbox['startCheckout']>[0]): Promise<boolean> {
    const container = this.ctx.container;
    if (container === undefined) return false;
    // A retried step starts over, so a failed earlier setup leaves nothing behind.
    if (container.running) await container.destroy();
    startWorkshopSandboxContainer(container);
    await container.setInactivityTimeout(checkoutPolicy(input.attemptId).idleMs);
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
    const archive = await this.env.WORKSHOP_PRIVATE_OBJECTS.get(input.archiveKey);
    if (archive === null) throw new Error(`The SDK archive of ${input.revision} is missing`);
    await runSetupProcess(container, 'unpacking', ['tar', '-xzf', '-', '--no-same-owner', '-C', AGENT_SANDBOX_SDK_ROOT], {
      cwd: '/',
      user: SANDBOX_USER,
      stdin: archive.body,
      timeoutMs: SETUP_TIMEOUT_MS,
    });
    return true;
  }

  /** Writes one file of the materials' copy. The path was validated by the Agent. */
  async writeMaterial(path: string, content: string): Promise<void> {
    const container = this.runningAgentContainer();
    await runSetupProcess(container, 'materials', ['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path], {
      cwd: '/',
      user: SANDBOX_USER,
      stdin: new Blob([content]).stream(),
      timeoutMs: SETUP_TIMEOUT_MS,
    });
  }

  /** Runs the SDK's own setup, which installs its tools. */
  async bootstrapCheckout(): Promise<void> {
    await runSetupProcess(this.runningAgentContainer(), 'bootstrap', ['bash', 'scripts/bootstrap.sh'], {
      cwd: AGENT_SANDBOX_SDK_ROOT,
      env: COMMAND_ENV,
      user: SANDBOX_USER,
      timeoutMs: BOOTSTRAP_TIMEOUT_MS,
    });
  }

  /** Fixed read-only operations. All caller data is passed as argv, never interpreted as shell code. */
  private async documentOperation(script: string, root: string, path: string, ...args: string[]): Promise<string | null> {
    const allowedRoots: readonly string[] = [AGENT_SANDBOX_SDK_ROOT, ...AGENT_ANALYSIS_ROOTS];
    if (!allowedRoots.includes(root)) return null;
    const resolve = 'file=$(realpath -e -- "$2") || exit 44\n'
      + 'case "$file" in "$1"|"$1"/*) ;; *) exit 44 ;; esac\n';
    const result = await runProcess(this.runningAgentContainer(),
      ['bash', '-c', resolve + script, 'document', root, path, ...args], {
        cwd: '/', env: COMMAND_ENV, user: SANDBOX_USER, timeoutMs: SETUP_TIMEOUT_MS,
      });
    if (result.kind === 'exited' && result.exitCode === 44) return null;
    if (result.kind !== 'exited' || result.exitCode !== 0 || result.truncated) {
      throw new Error('Sandbox document operation failed');
    }
    return result.output;
  }

  async readDocumentBytes({ root, path, offset, startLine }: AgentDocumentRequest): Promise<{ offset: number; bytes: Uint8Array } | null> {
    if (!Number.isSafeInteger(offset) || offset < 0
      || (startLine !== undefined && (!Number.isSafeInteger(startLine) || startLine < 1))) {
      throw new RangeError('Invalid document position');
    }
    const output = await this.documentOperation(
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
  }

  async searchSdkDocuments(directory: string, query: string): Promise<string[]> {
    const output = await this.documentOperation(
      '[ -d "$file" ] || exit 44\n'
        + 'rg --null --files-with-matches --fixed-strings --ignore-case --sort path -e "$3" -- "$file" | head -z -n 30\n'
        + 'case ${PIPESTATUS[0]} in 0|1|141) exit 0 ;; *) exit 1 ;; esac',
      AGENT_SANDBOX_SDK_ROOT, directory, query,
    );
    return output?.split('\0').filter(Boolean) ?? [];
  }

  /** Runs one of the Agent's commands. A stopped container stays stopped: its files are gone. */
  async runCommand(command: AgentSandboxCommand): Promise<AgentSandboxCommandResult> {
    const container = this.ctx.container;
    if (!container?.running) {
      return {
        kind: 'stopped',
        message: 'The sandbox has stopped. Its scratch files will not come back. The immutable Agent workspace is still readable.',
      };
    }
    const { cwd, timeoutMs } = agentSandboxCommandLimits(command);
    // `timeout` signals the command's whole process group, where killing bash alone
    // would leave its children running. The abort is only a backstop.
    const argv = ['timeout', '--kill-after=5s', `${timeoutMs / 1000}s`, 'bash', '-c', command.command];
    const result = await runProcess(container, argv, {
      cwd,
      env: COMMAND_ENV,
      user: SANDBOX_USER,
      timeoutMs: timeoutMs + COMMAND_KILL_MARGIN_MS,
    });
    return result.kind === 'exited' && result.exitCode === TIMEOUT_EXIT_CODE
      ? { kind: 'timed_out', output: result.output, truncated: result.truncated }
      : result;
  }

  /** The current checkout; a stopped container has lost its files. */
  private runningAgentContainer(): Container {
    const container = this.ctx.container;
    if (!container?.running) throw new Error('The Agent sandbox stopped');
    return container;
  }
}
