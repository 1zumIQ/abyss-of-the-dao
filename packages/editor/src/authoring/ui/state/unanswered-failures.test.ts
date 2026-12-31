import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';

import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';

import { authoring, requestData } from '../api/request';
import { WorkshopAuthoringApiError } from '../failures';
import { DraftMutationCoordinator } from './draft-mutation-coordinator';
import { reportDraftNavigationReplayFailure, settleDraftCommand } from './unanswered-failures';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function installReporter() {
  vi.stubGlobal('window', {
    location: { origin: 'https://daoyuan.example', href: 'https://daoyuan.example/workshop/editor' },
  });
  // The reporter also records each failure in the page console.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
  setWorkshopClientRemoteReporter(reporter);
  return reporter;
}

async function reportedOperations(reporter: ReturnType<typeof installReporter>, count: number) {
  await vi.waitFor(() => expect(reporter.reports).toHaveLength(count));
  return reporter.reports.map(({ failure }) => failure.operation);
}

describe('settleDraftCommand', () => {
  it('reports a failure the author was given no answer for under the command operation', async () => {
    const reporter = installReporter();
    settleDraftCommand(Effect.fail(new TypeError('entry list is not iterable')), 'delete_draft_entry');

    expect(await reportedOperations(reporter, 1)).toEqual(['delete_draft_entry']);
    expect(reporter.reports[0]?.failure).toMatchObject({ subsystem: 'authoring' });
  });

  it('leaves a failure the save status shows and a rejected request to their owners', async () => {
    const reporter = installReporter();
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
    coordinator.register('entries', { revision: 3, value: [] }, {
      load: async () => ({ revision: 3, value: [] }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'ENTRY_CONTENT_INVALID', message: 'rejected' },
    }), { status: 422 })));

    const shown = coordinator.structural('entries', 'convert_draft_entry', async () => {
      throw new WorkshopAuthoringApiError(422, 'ENTRY_CONVERSION_INVALID', 'conversion refused');
    });
    const rejected = requestData('/workshop/api/drafts/draft-1/entries/entry-1', z.unknown(), authoring('deleteEntry'), { method: 'DELETE' });
    settleDraftCommand(awaitPort(shown), 'convert_draft_entry');
    settleDraftCommand(awaitPort(rejected), 'delete_draft_entry');
    settleDraftCommand(Effect.fail(new DOMException('The command was aborted.', 'AbortError')), 'delete_draft_entry');
    await expect(shown).rejects.toThrow('conversion refused');
    await expect(rejected).rejects.toMatchObject({ status: 422 });
    // A failure that is reported marks the point every earlier settlement has passed.
    settleDraftCommand(Effect.fail(new Error('marker')), 'delete_draft_entries');

    expect(await reportedOperations(reporter, 1)).toEqual(['delete_draft_entries']);
  });
});

describe('reportDraftNavigationReplayFailure', () => {
  it('reports a traversal the browser refused to replay, but not one that was aborted', async () => {
    const reporter = installReporter();
    reportDraftNavigationReplayFailure(new DOMException('The editor closed.', 'AbortError'));
    reportDraftNavigationReplayFailure(new DOMException('Invalid key.', 'InvalidStateError'));

    expect(await reportedOperations(reporter, 1)).toEqual(['replay_draft_navigation']);
  });
});
