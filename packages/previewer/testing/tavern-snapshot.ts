import {
  normalizeWorkshopTavernSnapshot,
  type WorkshopTavernRegexV1,
  type WorkshopTavernSnapshotCoverageV2,
} from '@daoyuan/domain/tavern';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import { createLocalSnapshotFromVerifiedWorkshopTavern } from '@daoyuan/previewer/domain/tavern-local-snapshot';

const legacyCoverage = {
  primaryWorldbook: true, managedWorldbooks: true, characterRegexes: true,
  globalRegexes: true, presetRegexes: true, runtime: true, extensions: true, regexExecution: true,
} as const;

export const completeTavernCoverage = Object.freeze({
  ...legacyCoverage, characterScripts: true, scriptExecution: true,
}) satisfies WorkshopTavernSnapshotCoverageV2;

/** The local snapshot of a capture written in any accepted shape. */
export function createLocalSnapshotFromWorkshopTavern(capture: unknown): LocalSnapshotV1 {
  return createLocalSnapshotFromVerifiedWorkshopTavern(normalizeWorkshopTavernSnapshot(capture));
}

/** A fully observed V1 Tavern with no installation or entries. Each capture has fresh collections. */
export function emptyTavernSnapshot() {
  return {
    installation: null, componentSelection: null,
    worldbookEntries: [], regexes: [], externalRegexes: [], diagnostics: [],
    coverage: { ...legacyCoverage },
    environment: {
      runtime: { sillyTavernVersion: '1.18.0', tavernHelperVersion: '4.8.19' },
      regexExecution: { extensionEnabled: true, characterAllowed: true, activePreset: null },
      extensions: [],
    },
  };
}

/**
 * A fully observed current (data V5) Tavern with no installation or entries:
 * the card is one core, so no component selection is captured, and an
 * installation records its in-place replacements.
 */
export function currentTavernSnapshot() {
  const { componentSelection: _componentSelection, ...legacy } = emptyTavernSnapshot();
  return {
    ...legacy,
    scripts: [], unusableItems: [],
    coverage: { ...completeTavernCoverage },
    environment: { ...legacy.environment, scriptExecution: { characterEnabled: true } },
  };
}

export function tavernRegex(
  fields: Pick<WorkshopTavernRegexV1, 'id' | 'scriptName' | 'findRegex' | 'replaceString'> & Partial<WorkshopTavernRegexV1>,
): WorkshopTavernRegexV1 {
  return {
    enabled: true, trimStrings: [],
    source: { userInput: true, aiOutput: false, slashCommand: false, worldInfo: false, reasoning: false },
    destination: { display: false, prompt: true },
    runOnEdit: false, minDepth: null, maxDepth: null,
    ...fields,
  };
}

export function loreEntry(name = 'Core Lore', content = 'Published lore') {
  return {
    uid: 7,
    name,
    enabled: false,
    strategy: {
      type: 'selective' as const,
      keys: ['lore'],
      keysSecondary: { logic: 'and_any' as const, keys: [] },
      scanDepth: 4,
    },
    position: { type: 'after_character_definition' as const, role: 'system' as const, depth: 0, order: 100 },
    content,
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
    effect: { sticky: null, cooldown: null, delay: null },
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: false,
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  };
}
