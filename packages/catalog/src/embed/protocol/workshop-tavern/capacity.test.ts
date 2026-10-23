import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  WORKSHOP_TAVERN_READ_LIMITS,
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytesV5,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernRegexObservableV2,
  projectWorkshopTavernWorldbookObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernHostMessageCodec,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernRegexSchemaV2,
  workshopTavernSnapshotSchemaV3,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernSnapshotV3,
} from './contracts';

function regex() {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    scriptName: 'Observed Regex',
    enabled: false,
    findRegex: 'example',
    replaceString: '',
    trimStrings: [],
    source: { userInput: true, aiOutput: false, slashCommand: false,
      worldInfo: false, reasoning: false },
    destination: { display: true, prompt: false },
    runOnEdit: false,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
}

function worldbookEntry() {
  return {
    uid: 1,
    name: 'Observed entry',
    enabled: false,
    strategy: { type: 'constant' as const, keys: [],
      keysSecondary: { logic: 'and_any' as const, keys: [] },
      scanDepth: 'same_as_global' as const },
    position: { type: 'at_depth' as const, role: 'system' as const, depth: 4, order: 100 },
    content: '',
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
    effect: { sticky: null, cooldown: null, delay: null },
    outletName: '', group: '', groupOverride: false, groupWeight: 100,
    useGroupScoring: 'same_as_global' as const, matchWholeWords: null,
    caseSensitive: null, automationId: '', matchPersonaDescription: false,
    matchCharacterDescription: false, matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false, matchScenario: false, matchCreatorNotes: false,
    triggers: [], ignoreBudget: false,
  };
}

function snapshot(): WorkshopTavernSnapshotV3 {
  return {
    snapshotId: 'snapshot_0123456789', cardName: 'Character', installation: null,
    componentSelection: null, worldbookEntries: [], regexes: [], externalRegexes: [],
    coverage: { primaryWorldbook: true, managedWorldbooks: true, characterRegexes: true,
      globalRegexes: false, presetRegexes: false, runtime: false, extensions: false,
      regexExecution: false },
    environment: { runtime: null, extensions: [], regexExecution: null }, diagnostics: [],
  };
}

describe('Tavern observation capacity', () => {
  it('keeps complete large disabled observations in fingerprint projections without widening writes', () => {
    const text = 'x'.repeat(4 * 1_024 * 1_024);
    const keywords = Array.from({ length: 1_024 }, () => 'k'.repeat(16_384));
    const entry = { ...worldbookEntry(), content: text, group: text,
      outletName: text, automationId: text,
      strategy: { ...worldbookEntry().strategy, keys: keywords,
        keysSecondary: { logic: 'and_any' as const, keys: keywords } } };
    const observedRegex = { ...regex(), findRegex: text, replaceString: text,
      trimStrings: keywords };

    expect(workshopTavernObservedWorldbookEntrySchemaV2.parse(entry)).toEqual(entry);
    expect(workshopTavernObservedRegexSchemaV1.parse(observedRegex)).toEqual(observedRegex);
    for (const project of [projectWorkshopTavernWorldbookObservableV1,
      projectWorkshopTavernWorldbookObservableV2]) {
      expect(project(entry).content).toMatchObject({ content: text, strategy: entry.strategy });
    }
    for (const project of [projectWorkshopTavernRegexObservableV1,
      projectWorkshopTavernRegexObservableV2]) {
      expect(project(observedRegex).content).toMatchObject({ findRegex: text,
        replaceString: text, trimStrings: keywords });
    }
    expect(workshopTavernWorldbookEntrySchemaV2.safeParse(entry).success).toBe(false);
    expect(workshopTavernRegexSchemaV2.safeParse(observedRegex).success).toBe(false);
    // The one installation closure shared with the browser preview profile.
    // These pins are not capacity evidence — they make a change to the shared
    // ceiling a deliberate edit; the assertions around them measure the cost.
    expect(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages).toBe(768);
    expect(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).toBe(10_240);
    expect(WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes).toBe(16 * 1_024 * 1_024);
  });

  it('rejects observations above the text and keyword limits', () => {
    expect(workshopTavernObservedRegexSchemaV1.safeParse({ ...regex(),
      findRegex: 'x'.repeat(4 * 1_024 * 1_024 + 1) }).success).toBe(false);
    expect(workshopTavernObservedRegexSchemaV1.safeParse({ ...regex(),
      trimStrings: Array.from({ length: 1_025 }, () => '') }).success).toBe(false);
    expect(workshopTavernObservedRegexSchemaV1.safeParse({ ...regex(),
      trimStrings: ['x'.repeat(16_385)] }).success).toBe(false);
  });

  it('admits more than 4096 records and enforces one combined 16384 record budget', () => {
    const input = snapshot();
    input.regexes = Array.from({ length: 8_192 }, (_, index) => ({
      sourceId: `source_${index.toString().padStart(8, '0')}`, managed: null, regex: regex(),
    }));
    input.externalRegexes = Array.from({ length: 8_192 }, () => ({ scope: 'global', regex: regex() }));
    const bytes = encodeWorkshopTavernSnapshotBytesV5(input);
    expect(decodeWorkshopTavernSnapshotBytes(bytes).regexes).toHaveLength(8_192);
    expect(workshopTavernSnapshotSchemaV3.safeParse(input).success).toBe(true);
    input.externalRegexes.push({ scope: 'preset', regex: regex() });
    expect(workshopTavernSnapshotSchemaV3.safeParse(input).success).toBe(false);
    expect(() => encodeWorkshopTavernSnapshotBytesV5(input)).toThrowError(
      /combined record budget/,
    );
  }, 20_000);

  it('transfers a canonical v5 snapshot above the historical 16 MiB limit', () => {
    const input = snapshot();
    const content = 'x'.repeat(1_024 * 1_024);
    input.worldbookEntries = Array.from({ length: 17 }, (_, index) => ({
      sourceId: `source_${index.toString().padStart(8, '0')}`, source: 'primary',
      managed: null, entry: { ...worldbookEntry(), uid: index, content },
    }));
    const bytes = encodeWorkshopTavernSnapshotBytesV5(input);
    expect(bytes.byteLength).toBeGreaterThan(WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes);
    expect(bytes.byteLength).toBeLessThan(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes);
    expect(decodeWorkshopTavernSnapshotBytes(bytes).worldbookEntries).toHaveLength(17);
    expect(workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId: 'channel_0123456789',
      sessionNonce: 'session_0123456789', type: 'snapshot', actionId: 'action_0123456789',
      snapshotId: input.snapshotId, snapshotBytes: bytes,
    }).schemaVersion).toBe(WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION);
  }, 20_000);

  it('checks actual canonical escaped bytes and preserves ordinary schema failures', () => {
    const input = snapshot();
    input.regexes = Array.from({ length: 12 }, (_, index) => ({
      sourceId: `source_${index.toString().padStart(8, '0')}`, managed: null,
      regex: { ...regex(), replaceString: '\u0000'.repeat(1_024 * 1_024) },
    }));
    expect(() => encodeWorkshopTavernSnapshotBytesV5(input)).toThrowError(
      expect.objectContaining({ resource: 'snapshotBytes', limit: 64 * 1_024 * 1_024 }),
    );
    expect(() => decodeWorkshopTavernSnapshotBytes(
      new Uint8Array(64 * 1_024 * 1_024 + 1),
    )).toThrow();
    expect(() => encodeWorkshopTavernSnapshotBytesV5({ ...snapshot(), cardName: null } as never))
      .toThrowError(ZodError);
  }, 20_000);
});
