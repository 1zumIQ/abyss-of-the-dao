import { describe, expect, it } from 'vitest';
import { CanonicalJsonTextIndex } from '@daoyuan/schema/canonical-json';
import { ZodError } from 'zod';
import {
  WORKSHOP_CONTENT_LIMITS,
  WORKSHOP_CONTENT_NAME_MAX_LENGTH,
} from '@daoyuan/domain/dymod/content-text';
import { regexEntrySchemaV1, worldbookEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytesV4,
  encodeWorkshopTavernSnapshotBytesV5,
  encodeWorkshopTavernSnapshotBytes,
  normalizeWorkshopTavernSnapshot,
  measureWorkshopTavernSnapshotBytes,
  formatWorkshopManagedEntryMarkerV1,
  parseWorkshopManagedEntryMarkerV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernRegexObservableV2,
  projectWorkshopTavernWorldbookObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernHostMessageCodec,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernRegexSchemaV2,
  workshopTavernSnapshotSchemaV3,
  workshopTavernSnapshotSchemaV6,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernSnapshot,
  type WorkshopTavernSnapshotV3,
} from './contracts';
import { WORKSHOP_TAVERN_READ_LIMITS } from './read-limits';

// The combined record budget is the snapshot schemas' only root-level refinement.
const combinedRecordBudgetIssue = expect.objectContaining({
  issues: [expect.objectContaining({ path: [], code: 'custom' })],
});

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

/** The current snapshot shape, with character script coverage. */
function currentSnapshot(): WorkshopTavernSnapshot {
  const { componentSelection: _componentSelection, ...base } = snapshot();
  return {
    ...base,
    installation: null,
    externalRegexes: [],
    scripts: [],
    unusableItems: [],
    coverage: { ...base.coverage, characterScripts: true, scriptExecution: false },
    environment: { ...base.environment, scriptExecution: null },
  };
}

describe('Tavern observation capacity', () => {
  it('keeps complete large observations in fingerprint projections and writes them back unchanged', () => {
    const text = 'x'.repeat(WORKSHOP_CONTENT_LIMITS.text);
    const keywords = Array.from(
      { length: WORKSHOP_CONTENT_LIMITS.keywords },
      () => 'k'.repeat(WORKSHOP_CONTENT_LIMITS.keyword),
    );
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
    // Reads and writes share one set of per-field constraints.
    expect(workshopTavernWorldbookEntrySchemaV2.parse(entry)).toEqual(entry);
    expect(workshopTavernRegexSchemaV2.parse(observedRegex)).toEqual(observedRegex);
    // The one installation closure shared with the browser preview profile.
    // These pins are not capacity evidence — they make a change to the shared
    // ceiling a deliberate edit; the assertions around them measure the cost.
    expect(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages).toBe(768);
    expect(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).toBe(10_240);
  });

  it('rejects observations and writes above the shared text and keyword limits', () => {
    for (const schema of [workshopTavernObservedRegexSchemaV1, workshopTavernRegexSchemaV2]) {
      expect(schema.safeParse({ ...regex(),
        findRegex: 'x'.repeat(WORKSHOP_CONTENT_LIMITS.text + 1) }).success).toBe(false);
      expect(schema.safeParse({ ...regex(), trimStrings: Array.from(
        { length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, () => '',
      ) }).success).toBe(false);
      expect(schema.safeParse({ ...regex(),
        trimStrings: ['x'.repeat(WORKSHOP_CONTENT_LIMITS.keyword + 1)] }).success).toBe(false);
    }
  });

  it('preserves long extension-managed names through observation and transfer', () => {
    const metadata = `<!--ACU_SKILL_META_START${JSON.stringify({ skill: '半步超脱', notes: '注'.repeat(1_800) })}ACU_SKILL_META_END-->`;
    const reported = `人物详情：辟易川${metadata}`;
    const atLimit = `人物详情：${'名'.repeat(WORKSHOP_TAVERN_READ_LIMITS.name - 5)}`;
    expect(reported.length).toBeGreaterThan(1_024);
    const input = snapshot();
    input.cardName = atLimit;
    input.worldbookEntries = [reported, atLimit].map((name, index) => ({
      sourceId: `source_${index.toString().padStart(8, '0')}`, source: 'primary' as const,
      managed: null, entry: { ...worldbookEntry(), uid: index, name },
    }));
    input.regexes = [{ sourceId: 'source_00000002', managed: null,
      regex: { ...regex(), scriptName: reported } }];

    const decoded = decodeWorkshopTavernSnapshotBytes(encodeWorkshopTavernSnapshotBytesV5(input));
    expect(decoded.cardName).toBe(atLimit);
    expect(decoded.worldbookEntries.map(({ entry }) => entry.name)).toEqual([reported, atLimit]);
    expect(decoded.regexes[0]?.regex.scriptName).toBe(reported);
    expect(projectWorkshopTavernWorldbookObservableV2({ ...worldbookEntry(), name: reported }))
      .toEqual(projectWorkshopTavernWorldbookObservableV2(worldbookEntry()));
  });

  it('preserves authored boundary names through Tavern writes and observations', () => {
    const name = '名'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH);
    const worldbook = workshopTavernWorldbookEntrySchemaV2.parse({
      ...worldbookEntry(), name: worldbookEntrySchemaV1.shape.comment.parse(name),
    });
    const writtenRegex = workshopTavernRegexSchemaV2.parse({
      ...regex(), scriptName: regexEntrySchemaV1.shape.scriptName.parse(name),
    });

    expect(workshopTavernObservedWorldbookEntrySchemaV2.parse(worldbook).name).toBe(name);
    expect(workshopTavernObservedRegexSchemaV1.parse(writtenRegex).scriptName).toBe(name);
  });

  it('rejects authored, written and observed names above their shared limit', () => {
    const tooLong = 'x'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH + 1);
    expect(worldbookEntrySchemaV1.shape.comment.safeParse(tooLong).success).toBe(false);
    expect(regexEntrySchemaV1.shape.scriptName.safeParse(tooLong).success).toBe(false);
    expect(workshopTavernWorldbookEntrySchemaV2.safeParse({ ...worldbookEntry(),
      name: tooLong }).success).toBe(false);
    expect(workshopTavernRegexSchemaV2.safeParse({ ...regex(),
      scriptName: tooLong }).success).toBe(false);
    expect(workshopTavernObservedWorldbookEntrySchemaV2.safeParse({ ...worldbookEntry(),
      name: tooLong }).success).toBe(false);
    expect(workshopTavernObservedRegexSchemaV1.safeParse({ ...regex(),
      scriptName: tooLong }).success).toBe(false);
    expect(workshopTavernSnapshotSchemaV3.safeParse({ ...snapshot(),
      cardName: tooLong }).success).toBe(false);
  });

  it('writes every well-formed managed entry marker', () => {
    const marker = formatWorkshopManagedEntryMarkerV1({
      title: '题'.repeat(256),
      packageType: 'mod',
      packageId: `mod:${'p'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier - 4)}`,
      version: 'v'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
      artifactSha256Prefix: '0123456789abcdef',
      entryId: 'e'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
    });
    expect(marker.length).toBeGreaterThan(1_024);
    expect(parseWorkshopManagedEntryMarkerV1(marker)).not.toBeNull();
    expect(workshopTavernWorldbookEntrySchemaV2.parse({ ...worldbookEntry(), name: marker }).name)
      .toBe(marker);
    expect(workshopTavernRegexSchemaV2.parse({ ...regex(), scriptName: marker }).scriptName)
      .toBe(marker);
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
    expect(() => encodeWorkshopTavernSnapshotBytesV5(input)).toThrowError(combinedRecordBudgetIssue);
  });

  it('counts character scripts in the combined record budget of the current writer', () => {
    const input: WorkshopTavernSnapshot = {
      ...currentSnapshot(),
      regexes: Array.from({ length: 8_192 }, (_, index) => ({
        sourceId: `source_${index.toString().padStart(8, '0')}`, managed: null, regex: regex(),
      })),
      scripts: Array.from({ length: 8_192 }, (_, index) => ({
        sourceId: `script_${index.toString().padStart(8, '0')}`,
        managed: null,
        script: {
          id: `script-${index}`, name: '', enabled: false, content: 'x'.repeat(16), info: '',
          button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
        },
      })),
    };
    expect(decodeWorkshopTavernSnapshotBytes(encodeWorkshopTavernSnapshotBytes(input)).scripts)
      .toHaveLength(8_192);
    // An external Regex locator is a record too.
    input.externalRegexes = [{ scope: 'preset', position: 1, id: 'preset-regex', name: 'Preset', enabled: true }];
    expect(workshopTavernSnapshotSchemaV6.safeParse(input).success).toBe(false);
    expect(() => encodeWorkshopTavernSnapshotBytes(input)).toThrowError(combinedRecordBudgetIssue);
    // An unusable item is a record too.
    input.externalRegexes = [];
    input.unusableItems = [{ scope: 'characterRegexes', position: 1, id: null, name: null, enabled: true }];
    expect(workshopTavernSnapshotSchemaV6.safeParse(input).success).toBe(false);
  });

  it.each([
    ['sparse', '同一正文😀'],
    ['densely escaped', '\n中'],
  ])('rechecks every byte of a repeated capture including edited %s bodies sharing a prefix', (_case, unit) => {
    const prefix = unit.repeat(24_000 / unit.length);
    const input = currentSnapshot();
    input.worldbookEntries = ['one', 'two', 'three'].map((suffix, uid) => ({
      sourceId: `source_0000000${uid}`, source: 'primary', managed: null,
      entry: { ...worldbookEntry(), uid, content: prefix + '\n"\\' + suffix },
    }));
    const bytes = encodeWorkshopTavernSnapshotBytes(input);
    const previous = new CanonicalJsonTextIndex();
    decodeWorkshopTavernSnapshotBytes(bytes, { current: previous });
    const read = (capture: Uint8Array) => decodeWorkshopTavernSnapshotBytes(capture, {
      previous, current: new CanonicalJsonTextIndex(),
    });

    expect(read(bytes)).toEqual(input);
    const text = new TextDecoder().decode(bytes);
    const changed = new TextEncoder().encode(text.replace(input.snapshotId, 'refreshed_capture_01234').replace('two"', 'TWO"'));
    const result = read(changed);
    expect(result.snapshotId).toBe('refreshed_capture_01234');
    expect(result.worldbookEntries[1]!.entry.content).toBe(prefix + '\n"\\TWO');
    expect(() => read(new TextEncoder().encode(text.replace('\\n', '\n')))).toThrow();
    expect(() => read(new TextEncoder().encode(text.replace('one"', '\\u006fne"')))).toThrow();
  });

  it('transfers a canonical v5 snapshot above the historical 16 MiB limit', () => {
    const shippedV1ToV4Limit = 16 * 1_024 * 1_024;
    const input = snapshot();
    const content = 'x'.repeat(1_024 * 1_024);
    input.worldbookEntries = Array.from({ length: 17 }, (_, index) => ({
      sourceId: `source_${index.toString().padStart(8, '0')}`, source: 'primary',
      managed: null, entry: { ...worldbookEntry(), uid: index, content },
    }));
    const bytes = encodeWorkshopTavernSnapshotBytesV5(input);
    expect(bytes.byteLength).toBeGreaterThan(shippedV1ToV4Limit);
    expect(bytes.byteLength).toBeLessThan(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes);
    // The V4 fixture writer keeps the ceiling its shipped writer enforced.
    expect(() => encodeWorkshopTavernSnapshotBytesV4(input)).toThrowError(
      expect.objectContaining({ resource: 'snapshotBytes', limit: shippedV1ToV4Limit }),
    );
    expect(decodeWorkshopTavernSnapshotBytes(bytes).worldbookEntries).toHaveLength(17);
    expect(workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId: 'channel_0123456789',
      sessionNonce: 'session_0123456789', type: 'snapshot', actionId: 'action_0123456789',
      snapshotId: input.snapshotId, snapshotBytes: bytes,
    // The lowest host version that holds it; v9 pages read the same snapshot.
    }).schemaVersion).toBe(9);
  });

  it.each(['', 'ASCII', 'é', '中', '😀', 'é中😀\n\t"\\'])(
    'measures canonical UTF-8 like the writer for %j', (content) => {
      const input = normalizeWorkshopTavernSnapshot({
        ...snapshot(),
        regexes: [{ sourceId: 'source_0123456789', managed: null,
          regex: { ...regex(), replaceString: content } }],
      });
      expect(measureWorkshopTavernSnapshotBytes(input))
        .toBe(encodeWorkshopTavernSnapshotBytes(input).byteLength);
    },
  );

  it('checks actual canonical escaped bytes and preserves ordinary schema failures', () => {
    const input: WorkshopTavernSnapshot = {
      ...currentSnapshot(),
      regexes: Array.from({ length: 7 }, (_, index) => ({
        sourceId: `source_${index.toString().padStart(8, '0')}`, managed: null,
        // Multi-byte UTF-8 is measured as the writer encodes it.
        regex: { ...regex(), replaceString: '\u{1F600}\u00e9' },
      })),
    };
    const limit = WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes;
    let remaining = limit - encodeWorkshopTavernSnapshotBytes(input).byteLength;
    for (const { regex } of input.regexes) {
      // Each NUL occupies six canonical bytes, despite being one UTF-16 unit.
      const length = Math.min(
        Math.floor(remaining / 6), WORKSHOP_TAVERN_READ_LIMITS.text - regex.replaceString.length,
      );
      regex.replaceString += '\u0000'.repeat(length);
      remaining -= length * 6;
    }
    input.regexes.at(-1)!.regex.replaceString += 'x'.repeat(remaining);
    expect(encodeWorkshopTavernSnapshotBytes(input).byteLength).toBe(limit);
    expect(measureWorkshopTavernSnapshotBytes(input)).toBe(limit);
    input.regexes.at(-1)!.regex.replaceString += 'x';
    expect(() => encodeWorkshopTavernSnapshotBytes(input)).toThrowError(
      expect.objectContaining({ resource: 'snapshotBytes', limit, actual: limit + 1 }),
    );
    expect(() => measureWorkshopTavernSnapshotBytes(input)).toThrowError(
      expect.objectContaining({ resource: 'snapshotBytes', limit, actual: limit + 1 }),
    );
    expect(() => decodeWorkshopTavernSnapshotBytes(
      new Uint8Array(limit + 1),
    )).toThrow(expect.objectContaining({ issues: [expect.objectContaining({ path: [], code: 'custom' })] }));
    expect(() => encodeWorkshopTavernSnapshotBytes({ ...input, cardName: null } as never))
      .toThrowError(ZodError);
  }, 60_000);
});
