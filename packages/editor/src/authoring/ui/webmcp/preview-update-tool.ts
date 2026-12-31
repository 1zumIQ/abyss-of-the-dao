'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import {
  countUpdateOutcomes,
  workshopDraftUpdatePreviewSchema,
  workshopUpdateOutcomeSchema,
} from '@daoyuan/editor/authoring/domain';

import { draftPendingSaveSectionIds } from '../state/navigation-guard';
import {
  abortableRead,
  createDraftTool,
  draftPageSchema,
  nonnegativeSafeIntegerSchema,
  requireDraftPageRevision,
  type DraftToolRuntime,
} from './draft-tool-runtime';

/** Rows of each list in one page. */
const PAGE_ROWS = 100;

const previewUpdateInputSchema = z.strictObject({
  page: draftPageSchema.optional().describe("The nextPage of the previous result. Without it: the first page."),
});

const previewUpdateResultSchema = z.object({
  ...workshopDraftUpdatePreviewSchema.omit({ draftId: true }).shape,
  unsavedSectionIds: z.array(z.string()).readonly().describe("Sections with unsaved edits, which the preview does not cover."),
  totals: z.object({
    outcomes: z.record(workshopUpdateOutcomeSchema, nonnegativeSafeIntegerSchema),
    overlaps: nonnegativeSafeIntegerSchema,
    unchecked: nonnegativeSafeIntegerSchema,
  }).describe("Rows in all pages. A page holds the next rows of entries, overlaps and unchecked."),
  nextPage: draftPageSchema.nullable().describe("Pass it as page to continue. Null on the last page."),
});

/** Shows what an update does to installs that keep their switches, which a new default does not reach. */
export function createPreviewUpdateTool(runtime: DraftToolRuntime): WebMcpTool {
  return createDraftTool({
    name: 'daoyuan.workshop.preview_update',
    title: "Preview the update of existing installs",
    description: "Compare a new install of the saved draft with an update from the published version. An update keeps the player's switch of every entry whose ID stays, so an entry that is now off by default stays on for players who had it on. Also lists kept entries with the same text or a shared trigger key as a replacement. Installs are simulated from published defaults: no player's choices are read or changed, and an overlap does not prove that both entries trigger.",
    inputSchema: previewUpdateInputSchema,
    effect: 'none',
    dataSchema: previewUpdateResultSchema,
    failureMessage: "The update could not be previewed.",
    run: ({ page }, signal) => Effect.gen(function* () {
      const { draftId: _, ...preview } = yield* abortableRead(runtime.api.getUpdatePreview(runtime.draftId), signal);
      const revision = requireDraftPageRevision(runtime, preview.revision, page);
      const { entries, overlaps, unchecked } = preview;
      const start = page?.offset ?? 0;
      const end = start + PAGE_ROWS;
      return {
        ...preview,
        unsavedSectionIds: draftPendingSaveSectionIds(runtime.coordinator.getSnapshot()),
        totals: { outcomes: countUpdateOutcomes(entries), overlaps: overlaps.length, unchecked: unchecked.length },
        entries: entries.slice(start, end),
        overlaps: overlaps.slice(start, end),
        unchecked: unchecked.slice(start, end),
        nextPage: Math.max(entries.length, overlaps.length, unchecked.length) > end ? { revision, offset: end } : null,
      };
    }),
  });
}
