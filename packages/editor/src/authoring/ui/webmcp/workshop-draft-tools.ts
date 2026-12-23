'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { defaultWorkshopDraftToolApi, type WorkshopDraftToolApi } from './draft-tool-api';
import type { DraftReleaseCommandResult } from '../state/release-command';
import type { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import {
  type CurrentDraftSectionBinding,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { createEntriesTool } from './entries-tools';
import { createAuthoringGuideTool } from './authoring-guide-tool';
import { createCurrentSectionTools, createEntrySourceTool, createInspectTool } from './inspect-current-tools';
import {
  createReferenceReadTools,
  createReleaseTools,
  createWikiTools,
} from './release-wiki-tools';
import { createAssetsTools } from './assets-tools';
import { createOpeningPresetsTool } from './opening-presets-tools';
import { createDependenciesTool } from './dependencies-tool';

export interface CreateWorkshopDraftToolsOptions {
  coordinator: DraftMutationCoordinator;
  editor: WorkshopAuthoringEditorReadModelV1;
  currentBinding: CurrentDraftSectionBinding | null;
  getCurrentBinding: () => CurrentDraftSectionBinding | null;
  getStructuralAnchor?: () => string | null;
  invalidateCurrentBinding: (token: string) => void;
  mutationToolsEnabled: boolean;
  /** Script-specific actions are advertised only when true. */
  scriptEditingEnabled?: boolean;
  applyReleaseCommand: (result: DraftReleaseCommandResult) => void;
  api?: Partial<WorkshopDraftToolApi>;
}

/**
 * The Draft provider is the single lifecycle owner. Domain files create tools,
 * while this composition decides which permission-scoped surface is advertised.
 */
export function createWorkshopDraftTools(
  options: CreateWorkshopDraftToolsOptions,
): WebMcpTool[] {
  const runtime: DraftToolRuntime = {
    api: { ...defaultWorkshopDraftToolApi, ...options.api },
    coordinator: options.coordinator,
    editor: options.editor,
    draftId: options.editor.draft.draftId,
    getCurrentBinding: options.getCurrentBinding,
    getStructuralAnchor: options.getStructuralAnchor
      ?? (() => options.getCurrentBinding()?.sectionId ?? null),
    invalidateCurrentBinding: options.invalidateCurrentBinding,
    mutationToolsEnabled: options.mutationToolsEnabled,
    scriptEditingEnabled: options.scriptEditingEnabled ?? false,
    applyReleaseCommand: options.applyReleaseCommand,
  };

  const tools: WebMcpTool[] = [
    createAuthoringGuideTool(),
    createInspectTool(runtime),
    createEntrySourceTool(runtime),
    ...createCurrentSectionTools(runtime, options.currentBinding),
    ...createReferenceReadTools(runtime),
  ];
  tools.push(createDependenciesTool(runtime));
  const openingPresets = createOpeningPresetsTool(runtime);
  if (openingPresets) tools.push(openingPresets);
  const entries = createEntriesTool(runtime);
  if (entries) tools.push(entries);
  tools.push(
    ...createAssetsTools(runtime),
    ...createReleaseTools(runtime),
    ...createWikiTools(runtime),
  );
  return tools;
}

export type { CurrentDraftSectionBinding } from './draft-tool-contracts';
export type { WorkshopDraftToolApi } from './draft-tool-api';
