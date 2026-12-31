'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';

import { defaultWorkshopDraftToolApi, type WorkshopDraftToolApi } from './draft-tool-api';
import type { DraftToolAccess, DraftToolRuntime } from './draft-tool-runtime';
import { createEntriesTool } from './entries-tools';
import { createAuthoringGuideTool } from './authoring-guide-tool';
import { createEntrySourceTool, createInspectTool } from './inspect-current-tools';
import { createPreviewUpdateTool } from './preview-update-tool';
import { createReadEntriesTool } from './read-entries-tool';
import { createReleaseTools, createTargetSearchTool, createWikiTools } from './release-wiki-tools';
import { createAssetsTool, createImageUsesTool } from './assets-tools';
import { createOpeningPresetsTool } from './opening-presets-tools';
import { createDependenciesTool } from './dependencies-tool';

/** The page's own operations unless a test supplies some of them. */
export function createDraftToolRuntime(
  { api, ...page }: Omit<DraftToolRuntime, 'api'> & Readonly<{ api?: Partial<WorkshopDraftToolApi> }>,
): DraftToolRuntime {
  return { ...page, api: { ...defaultWorkshopDraftToolApi, ...api } };
}

// The Draft provider owns three lifetimes, so that a refresh, a section change
// or a lost permission withdraws only the tools it concerns.

/** The tools that only read. They answer for as long as the Draft page is open. */
export function createDraftReadTools(runtime: DraftToolRuntime): readonly WebMcpTool[] {
  return [
    createAuthoringGuideTool(),
    createInspectTool(runtime),
    createReadEntriesTool(runtime),
    createPreviewUpdateTool(runtime),
    createImageUsesTool(runtime),
    createEntrySourceTool(runtime),
    createTargetSearchTool(runtime),
    ...createWikiTools(runtime),
  ];
}

/** The tools that change the Draft, as far as its state and the author's permissions allow. */
export function createDraftChangeTools(runtime: DraftToolRuntime, access: DraftToolAccess): readonly WebMcpTool[] {
  return [
    createDependenciesTool(runtime, access),
    createOpeningPresetsTool(runtime, access),
    createEntriesTool(runtime, access),
    createAssetsTool(runtime, access),
    ...createReleaseTools(runtime, access),
  ].filter((tool) => tool !== null);
}

export { createDraftSectionTools } from './inspect-current-tools';
export type { DraftToolAccess, DraftToolRuntime } from './draft-tool-runtime';
export type { CurrentDraftSectionBinding } from './draft-tool-contracts';
export type { WorkshopDraftToolApi } from './draft-tool-api';
