import { failed } from '@daoyuan/cli/operation';
import { createOperatorClient, resolveOperatorCredential } from '@daoyuan/cli/operator';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { wikiGenerateContract } from './contract';
import { step } from '../../kernel/step';

// Operator clients can address older Workers. Keep additional skip reasons
// reported by a newer Worker and preserve absence on earlier v1 releases.
const keptCount = z.number().int().nonnegative();
const unavailable = z.object({
  status: z.literal('unavailable'), reason: z.string(), problems: z.array(z.string()),
});
const readyV1 = z.object({
  status: z.literal('ready'),
  packageId: z.string(),
  model: z.string(),
  sdkRevision: z.string(),
  runs: z.array(z.object({
    release: z.object({ releaseId: z.string(), version: z.string() }),
    fallback: z.boolean(),
    entries: z.number(),
    kept: z.object({ human: keptCount, hidden: keptCount, newer_source: keptCount }).catchall(keptCount),
    runId: z.string().nullable(),
    lanes: z.array(z.object({
      lane: z.number(),
      groups: z.number(),
      entries: z.number(),
      workflowRunId: z.string().nullable(),
    })),
  })),
});
const readyV2 = readyV1.extend({ model: z.string().nullable(), sdkRevision: z.string().nullable() });
const responseSchema = z.discriminatedUnion('schemaVersion', [
  z.object({ schemaVersion: z.literal(1), data: z.discriminatedUnion('status', [unavailable, readyV1]) }),
  z.object({ schemaVersion: z.literal(2), data: z.discriminatedUnion('status', [unavailable, readyV2]) }),
]);

const UNAVAILABLE: Readonly<Record<string, string>> = {
  disabled: 'the workshop-wiki-generation flag is off for this package',
  unconfigured: 'the WikiSummaryAgent has no settings',
  settings_invalid: 'the WikiSummaryAgent settings are invalid',
  credential_missing: 'the WikiSummaryAgent provider credential is not set',
  sdk_unavailable: 'the Wiki SDK commit the settings name is not published for this Workshop version',
};

/**
 * Asks the target's Workshop to plan the generation runs of a package, and
 * with `--apply` to start them: one for its highest available release and
 * one for each older release a yank fallback writes from. A run writes the
 * entries the automatic rule would select a result for: those without a
 * document, and Agent-written ones whose source is older or yanked. Results
 * are selected and published by the Workshop as they are accepted; this
 * command returns once the lanes are started.
 */
export default defineOperation(wikiGenerateContract, Effect.fn('ops-cli.wiki.generate')(function* (input, context) {
  const credential = yield* step(context, 'resolve-credential', portStep(() => (
    resolveOperatorCredential(input.target, context.environment, context.repositoryRoot)
  )));
  const client = createOperatorClient(input.target, credential, context.signal);
  const clientRequestId = input.apply ? input.clientRequestId ?? uuidV7() : undefined;
  if (clientRequestId) context.log.info(`Wiki generation request ID: ${clientRequestId}`);
  const outcome = yield* step(context, input.apply ? 'start-generation' : 'plan-generation', Effect.gen(function* () {
  return (
    (yield* awaitPort(client.json({
      method: 'POST',
      path: '/workshop/api/admin/wiki/generation',
      idempotencyKey: clientRequestId,
      body: {
        schemaVersion: 1,
        data: {
          packageId: input.package,
          ...(input.entry === undefined ? {} : { entryIds: input.entry }),
          apply: input.apply,
        },
      },
      schema: responseSchema,
    }))).data.data
  );
}), { debug: { operation: wikiGenerateContract.id, input: { ...input, clientRequestId } } });
  if (outcome.status === 'unavailable') {
    const detail = outcome.problems.length === 0 ? '' : ` (${outcome.problems.join(', ')})`;
    return yield* Effect.fail(failed(`Wiki generation is unavailable on ${input.target}: ${UNAVAILABLE[outcome.reason] ?? outcome.reason}${detail}`));
  }
  return {
    status: 'passed',
    data: {
      target: input.target,
      package: outcome.packageId,
      applied: input.apply,
      ...(clientRequestId === undefined ? {} : { clientRequestId }),
      model: outcome.model,
      sdkRevision: outcome.sdkRevision,
      runs: outcome.runs,
    },
  };
}));
