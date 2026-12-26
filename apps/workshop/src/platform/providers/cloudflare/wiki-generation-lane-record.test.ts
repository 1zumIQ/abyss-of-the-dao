import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WikiGenerationEntryOutcome } from '@daoyuan/wiki-authoring/agent/generation';

import {
  logWikiGenerationLaneInterruption,
  logWikiGenerationLaneResult,
} from './wiki-generation-lane-record';

const executionId = 'wiki-generation-019b1022-8a8e-7a86-96e8-3d458ac31001-0';
const lane = { runId: '019b1022-8a8e-7a86-96e8-3d458ac31001', lane: 0, packageId: 'dlc:daoyuan.example', version: '1.0.0' };
const entries: readonly WikiGenerationEntryOutcome[] = [
  { entryId: 'first', status: 'failed', reason: 'not_run' },
  { entryId: 'second', status: 'failed', reason: 'not_run' },
  { entryId: 'third', status: 'refused', problems: [] },
];
const measured = { entries, usage: null, startedAt: 1_000, finishedAt: 4_500 };
const measurements = {
  entries: 3,
  counts: { failed: 2, refused: 1 },
  failedByReason: { not_run: 2 },
  usage: null,
  wallMs: 3_500,
};

afterEach(() => vi.restoreAllMocks());

function recorded(write: () => void): unknown {
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  write();
  expect(info).toHaveBeenCalledOnce();
  return JSON.parse(String(info.mock.calls[0]?.[0]));
}

/** Operators filter Workers Logs by these names; see docs/operations/wiki-datasets.md. */
describe('wiki.generation_lane records', () => {
  it('records what a completed lane wrote and spent, with the model that wrote it', () => {
    expect(recorded(() => logWikiGenerationLaneResult({
      ...lane, status: 'completed', model: 'anthropic:direct/writer@default', sdkRevision: 'revision', ...measured,
    }, executionId))).toEqual({
      event: 'wiki.generation_lane', executionId, ...lane,
      status: 'completed', model: 'anthropic:direct/writer@default', sdkRevision: 'revision', ...measurements,
    });
  });

  it('records why a lane did not run', () => {
    expect(recorded(() => logWikiGenerationLaneResult({
      ...lane, status: 'unavailable', reason: 'sdk_unavailable', refreshed: 2,
    }, executionId))).toEqual({
      event: 'wiki.generation_lane', executionId, ...lane, status: 'unavailable', reason: 'sdk_unavailable', refreshed: 2,
    });
  });

  it('records what an interrupted lane had written and spent', () => {
    const reason = 'image_refresh_timeout';
    expect(recorded(() => logWikiGenerationLaneInterruption({ ...lane, reason, ...measured }, executionId))).toEqual({
      event: 'wiki.generation_lane', executionId, ...lane, status: 'interrupted', reason, ...measurements,
    });
  });
});
