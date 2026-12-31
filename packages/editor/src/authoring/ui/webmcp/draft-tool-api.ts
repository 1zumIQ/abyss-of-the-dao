'use client';
import {
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { AgentKnowledgeSearchPageInput } from '@daoyuan/publishing/agent-knowledge/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  deleteAsset,
  deleteCover,
  getAssetReferences,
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
  editEntries,
  getEntry,
  getEntryList,
  getEntrySource,
  importEntries,
  reorderEntries,
  updateEntry,
  updateEntryMetadata,
} from '../api/entries';
import { getEditorShell } from '../api/editor-shell';
import { getOpeningPresets, saveOpeningPresets } from '../api/opening-presets';
import { getReadmeSection } from '../api/readme';
import {
  getReplacementOriginal,
  listReplacementTargets,
} from '../api/replacements';
import {
  getDraftResolutionPreview,
  getRelationsSection,
  saveRelationsSection,
  searchRegistryTargets,
} from '../api/relations';
import {
  getDraftDiff,
  getEntryDetails,
  getUpdatePreview,
  getValidationRun,
  startValidation,
  submitDraft,
} from '../api/release';
import { getValidationFindings } from '../api/validation-findings';

/** The operations the Draft tools run; the editor's pages call the same functions. */
export const defaultWorkshopDraftToolApi = {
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
  getAssetReferences,
  getDraftDiff,
  getEntryDetails,
  getUpdatePreview,
  getValidationRun,
  getValidationFindings,
  searchRegistryTargets,
  getDraftResolutionPreview,
  createEntry,
  importEntries,
  updateEntry,
  updateEntryMetadata,
  getEntrySource,
  convertEntry,
  deleteEntry,
  editEntries,
  reorderEntries,
  getReplacementOriginal,
  listReplacementTargets,
  renameAsset,
  deleteAsset,
  deleteCover,
  startValidation,
  submitDraft,
  searchWikiKnowledge: (input: AgentKnowledgeSearchPageInput, signal: AbortSignal) => runPromise(
    awaitPort(searchWikiAgentKnowledge(input, { origin: window.location.origin }, signal)).pipe(Effect.map(({ data }) => data)),
  ),
  readWikiKnowledge: (input: Readonly<{ canonicalPath: string }>, signal: AbortSignal) => runPromise(
    awaitPort(readWikiAgentKnowledge(input, { origin: window.location.origin }, signal)).pipe(Effect.map(({ data }) => data)),
  ),
};

export type WorkshopDraftToolApi = typeof defaultWorkshopDraftToolApi;
