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
 * the wait ends at or after it. Either way the caller gets Think's error.
 */
export async function promptWithDeadline<Schema extends z.ZodObject>(
  step: ThinkWorkflowStep,
  agent: AgentPromptSubmissions,
  name: string,
  options: Readonly<{ prompt: string; output: Schema; timeout: AgentDuration }>,
): Promise<z.infer<Schema>> {
  const deadline = await step.do(`${name}:deadline`, async () => Date.now() + durationMs(options.timeout));
  try {
    return await step.prompt(name, { ...options, cancelOnTimeout: false });
  } catch (error) {
    if (agentPromptTimedOut(error) && Date.now() >= deadline) {
      const { submissionId } = error as Error & Readonly<{ submissionId: string }>;
      // As in Think, a cancellation that fails still leaves the timeout to the caller.
      await agent.cancelSubmission(submissionId, AGENT_PROMPT_DEADLINE_REASON).catch(() => undefined);
    }
    throw error;
  }
}
