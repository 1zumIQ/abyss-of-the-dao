import 'server-only';

import { z } from 'zod';
import { agentPromptTimedOut, type AgentConversationStep } from '@daoyuan/agent-runtime/conversation';

import { SCRIPT_REVIEW_CONTINUATION_STEPS } from './agent-review';

const MINUTE_MS = 60_000;

/** Think reports this terminal submission state after recovering an interrupted, already-applied message. */
function interruptedSubmission(error: unknown): error is Error & { submissionId: string } {
  return error instanceof Error && 'submissionId' in error && typeof error.submissionId === 'string'
    && (agentPromptTimedOut(error) || (
    error.name === 'ThinkPromptError' && error.message === 'Submission was interrupted after messages were applied.'
  ));
}

/**
 * Leave ordinary reviews and answer correction on their original durable steps.
 * After a lost submission, keep the same attempt and give each continuation
 * its own submission, wait event and short model budget. A checkpoint lives
 * in the Workflow journal even if the next Agent alarm never finishes.
 */
export function resumableReviewStep(
  step: AgentConversationStep,
  maxSteps: number,
  beginRecovery: (submissionId: string) => Promise<void>,
): AgentConversationStep {
  const stepsPerSlice = Math.min(maxSteps, SCRIPT_REVIEW_CONTINUATION_STEPS);
  const sliceLimit = Math.floor(maxSteps / stepsPerSlice);
  let slices = 0;
  let deadline = 0;
  let interrupted: Error | undefined;
  let checkpoint: string | undefined;

  return {
    do: (name, run) => step.do(name, run),
    async prompt(name, options) {
      if (interrupted === undefined) {
        try {
          return await step.prompt(name, options);
        } catch (error) {
          if (!interruptedSubmission(error)) throw error;
          interrupted = error;
          deadline = await step.do('begin review continuation', async () => {
            await beginRecovery(error.submissionId);
            return Date.now() + options.timeoutMinutes * MINUTE_MS;
          });
        }
      }

      const output = z.object({
        result: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('complete'), answer: options.output }),
          z.object({ kind: z.literal('checkpoint'), notes: z.string().trim().min(1).max(4000)
            .describe('Reviewed entries, verified locations and findings, and specific work still outstanding') }),
        ]),
      });
      while (slices < sliceLimit) {
        const part = `review continuation ${++slices}`;
        const minutes = await step.do(`${part} budget`, async () => (
          Math.min(4, Math.floor((deadline - Date.now()) / 1000) / 60)
        ));
        if (minutes <= 0) break;
        try {
          const { result } = await step.prompt(part, {
            output, timeoutMinutes: minutes,
            prompt: [
              options.prompt,
              'Continue the same review from the retained conversation, immutable materials and evidence.',
              'Use the read-only workspace tools. Preserve verified findings and report any unresolved coverage.',
              'Return complete only after reviewing every script. If work remains at the end of this short turn,',
              'return a checkpoint with concrete evidence and outstanding work for the next turn.',
              ...(checkpoint === undefined ? [] : [`Prior review notes (evidence): ${JSON.stringify(checkpoint)}`]),
            ].join('\n'),
          });
          if ('notes' in result) checkpoint = result.notes;
          else if ('answer' in result) return options.output.parse(result.answer);
        } catch (error) {
          if (!interruptedSubmission(error)) throw error;
          interrupted = error;
          await step.do(`${part} settle interruption`, () => beginRecovery(error.submissionId));
        }
      }
      throw interrupted;
    },
  };
}
