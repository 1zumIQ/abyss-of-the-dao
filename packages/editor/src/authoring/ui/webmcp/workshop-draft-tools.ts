'use client';
import {
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  deleteAsset,
  deleteCover,
  getAssets,
  getStyle,
  getStyleList,
  renameAsset,
} from '../api/assets';
import { getBasicSection } from '../api/basic';
import {
  convertEntry,
  createEntry,
  deleteEntry,
  getEntry,
  getEntryList,
  getEntrySource,
  importEntries,
  reorderEntries,
  updateEntryMetadata,
} from '../api/entries';
import { getEditorShell } from '../api/editor-shell';
import { getOpeningPresets, saveOpeningPresets } from '../api/opening-presets';
import { getReadmeSection } from '../api/readme';
import {
  createReplacement,
  getReplacementOriginal,
  listReplacementTargets,
  updateReplacement,
} from '../api/replacements';
import {
  getDraftResolutionPreview,
  getRelationsSection,
  saveRelationsSection,
  searchRegistryTargets,
} from '../api/relations';
import {
  getDraftDiff,
  getValidationRun,
  startValidation,
  submitDraft,
} from '../api/release';
import { getValidationFindings } from '../api/validation-findings';
import type { DraftReleaseCommandResult } from '../state/release-command';
import type { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import {
  type CurrentDraftSectionBinding,
  type DraftToolRuntime,
  type WorkshopDraftToolApi,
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

const defaultWorkshopDraftToolApi: WorkshopDraftToolApi = {
  getEditorShell,
  getBasicSection,
  getRelationsSection,
  saveRelationsSection,
  getReadmeSection,
  getOpeningPresets,
  saveOpeningPresets,
  getEntryList,
  getEntry,
  getStyleList,
  getStyle,
  getAssets,
  getDraftDiff,
  getValidationRun,
  getValidationFindings,
  searchRegistryTargets,
  getDraftResolutionPreview,
  createEntry,
  importEntries,
  updateEntryMetadata,
  getEntrySource,
  convertEntry,
  deleteEntry,
  reorderEntries,
  getReplacementOriginal,
  listReplacementTargets,
  createReplacement,
  updateReplacement,
  renameAsset,
  deleteAsset,
  deleteCover,
  startValidation,
  submitDraft,
  searchWikiKnowledge: (input, signal) => runPromise(
    awaitPort(searchWikiAgentKnowledge(input, { origin: window.location.origin }, signal)).pipe(Effect.map(({ data }) => data)),
  ),
  readWikiKnowledge: (input, signal) => runPromise(
    awaitPort(readWikiAgentKnowledge(input, { origin: window.location.origin }, signal)).pipe(Effect.map(({ data }) => data)),
  ),
};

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
export type { WorkshopDraftToolApi } from './draft-tool-runtime';
