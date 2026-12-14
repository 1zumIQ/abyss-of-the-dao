import { failed } from '@daoyuan/cli/operation';
import { createOperatorClient, resolveOperatorCredential } from '@daoyuan/cli/operator';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { wikiImagesContract } from './contract';
import { step } from '../../kernel/step';

export const WIKI_RELEASE_IMAGES_PATH = '/workshop/api/admin/wiki/release-images';

/** A release never needs this many batches; the bound only stops a server that makes no progress. */
const MAX_BATCHES = 200;

// The Workshop Wiki release images wire contract, version 1.
const responseSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    imageCount: z.number(),
    created: z.number(),
    reused: z.number(),
    pending: z.number(),
    entries: z.array(z.object({
      entryId: z.string(),
      kind: z.string(),
      externalImageCount: z.number(),
      images: z.array(z.object({
        url: z.string(),
        theme: z.string(),
        width: z.number(),
        height: z.number(),
        og: z.object({ url: z.string(), width: z.number(), height: z.number() }),
      })),
    })),
  }),
});

/**
 * Asks the target's Workshop for the complete images of one release's
 * character and Worldbook entries. With `--apply` the Workshop derives the
 * missing OG images in batches until none is pending; without it nothing is
 * written and `pending` counts the missing ones.
 */
export default defineOperation(wikiImagesContract, Effect.fn('ops-cli.wiki.images')(function* (input, context) {
  const credential = yield* step(context, 'resolve-credential', portStep(() => (
    resolveOperatorCredential(input.target, context.environment, context.repositoryRoot)
  )));
  const client = createOperatorClient(input.target, credential, context.signal);
  const request = () => client.json({
    method: 'POST',
    path: WIKI_RELEASE_IMAGES_PATH,
    body: { schemaVersion: 1, data: { packageId: input.package, version: input.version, apply: input.apply } },
    schema: responseSchema,
  });

  let created = 0;
  let batches = 0;
  const last = yield* step(context, input.apply ? 'prepare-images' : 'plan-images', Effect.gen(function* () {
    let response = (yield* awaitPort(request())).data.data;
    for (batches = 1; input.apply && response.pending > 0; batches += 1) {
      created += response.created;
      if (response.created === 0 || batches >= MAX_BATCHES) {
        return yield* Effect.fail(failed(`${response.pending} images of ${input.package} ${input.version} stay unprepared after ${batches} batches`));
      }
      response = (yield* awaitPort(request())).data.data;
    }
    created += response.created;
    return response;
  }));

  return {
    status: 'passed',
    data: {
      target: input.target,
      package: input.package,
      version: input.version,
      applied: input.apply,
      batches,
      imageCount: last.imageCount,
      created,
      pending: last.pending,
      entries: last.entries.map(({ entryId, kind, images, externalImageCount }) => ({
        entryId,
        kind,
        externalImageCount,
        images: images.map(({ url, theme, width, height, og }) => ({ theme, url, width, height, og })),
      })),
    },
  };
}));
