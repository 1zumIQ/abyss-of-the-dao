import { expect, it } from 'vitest';

import { wikiGenerationResponseCodec } from './wiki-queue';

it('keeps configured generation replies readable by v1 operators and uses v2 for absent writing settings', () => {
  const v1 = {
    schemaVersion: 1,
    data: {
      status: 'ready', packageId: 'dlc:daoyuan.example', model: 'anthropic:direct/writer@default',
      sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
      runs: [{
        release: { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac3720a', version: '1.2.0' },
        fallback: false, entries: 1, runId: null,
        kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 },
        lanes: [{ lane: 0, groups: 1, entries: 1, workflowRunId: null }],
      }],
    },
  } as const;
  expect(wikiGenerationResponseCodec.decode(v1).data).toEqual(v1.data);
  expect(wikiGenerationResponseCodec.encode(v1.data)).toEqual(v1);

  const refresh = { ...v1.data, model: null, sdkRevision: null };
  expect(wikiGenerationResponseCodec.encode(refresh)).toEqual({ schemaVersion: 2, data: refresh });
  expect(wikiGenerationResponseCodec.safeDecode({ schemaVersion: 1, data: refresh }).success).toBe(false);
});
