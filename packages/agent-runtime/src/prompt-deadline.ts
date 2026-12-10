import 'server-only';

import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { z } from 'zod';

import { agentPromptTimedOut } from '@daoyuan/agent-runtime/conversation';
import type { AgentDuration } from '@daoyuan/agent-runtime/model-retry';

/** The Agent whose submission a prompt's Workflow cancels once the prompt's deadline passes. */
export type AgentPromptSubmissions = Readonly<{
  cancelSubmission(submissionId: string, reason?: string): Promise<unknown>;
}>;

/** Think's own reason, which the Agent records on the submission it cancels. */
const AGENT_PROMPT_DEADLINE_REASON = 'Workflow prompt wait timed out';

function durationMs(duration: AgentDuration): number {
  const [amount, unit = ''] = duration.split(' ');
  return Number(amount) * (unit.startsWith('minute') ? 60_000 : 1_000);
}

/**
 * Think's `step.prompt()`, which cancels the Agent's submission only once the
 * prompt's deadline has passed.
 *
 * Think 0.22 reports any end of its event wait as a timeout, and cancels the
 * submission unless told not to. The platform also ends that wait when it shuts
 * down an idle Workflow invocation; the submission is still running, and the
 * next replay waits for it again. So Think never cancels here. The Workflow
 * records the deadline in its own step, just before Think's submission step,
 * so it never falls later than the wait's own timeout, and cancels only when
 * the wait ends at or after it.
 *
 * Think's submission step, with any retry of it, lies between the recorded
 * deadline and the start of the wait. A shutdown after the deadline but
 * before the wait's own timeout therefore still cancels. The deadline and the
 * check read the clocks of the hosts that ran them; skew between those larger
 * than that gap can let a real timeout pass without a cancellation.
 *
 * Either way the caller gets Think's error unchanged, as before this wrapper:
 * a wait that ended before the deadline still reads as a timeout. The steps
 * that settle it are expected not to persist, because the invocation is
 * shutting down. #861's shut-down Script Review and Wiki Generation waits all
 * completed on their replay.
 *
 * `now` is the host's clock in milliseconds, which both the deadline and the
 * check read.
 */
export async function promptWithDeadline<Schema extends z.ZodObject>(
  step: ThinkWorkflowStep,
  agent: AgentPromptSubmissions,
  name: string,
  options: Readonly<{ prompt: string; output: Schema; timeout: AgentDuration }>,
  { now = Date.now }: Readonly<{ now?: () => number }> = {},
): Promise<z.infer<Schema>> {
  const deadline = await step.do(`${name}:deadline`, async () => now() + durationMs(options.timeout));
  try {
    return await step.prompt(name, { ...options, cancelOnTimeout: false });
  } catch (error) {
    if (agentPromptTimedOut(error) && now() >= deadline) {
      const { submissionId } = error as Error & Readonly<{ submissionId: string }>;
      try {
        await agent.cancelSubmission(submissionId, AGENT_PROMPT_DEADLINE_REASON);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Think's own cancel-on-timeout drops this failure too: the caller settles Think's timeout either way and cannot act on a cancellation that failed, even one that threw before it returned
      } catch {
        // See the directive above.
      }
    }
    throw error;
  }
}
