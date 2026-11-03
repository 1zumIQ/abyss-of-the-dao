import { describe, expect, it } from 'vitest';

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  decodeLocalSnapshotBytes,
  decodeLocalSnapshotFile,
  isLocalSnapshotCoverageComplete,
} from './local-snapshot';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';

const encoder = new TextEncoder();
const regexId = '01890d57-02d8-4cc1-98a1-123456789abc';

function createCard() {
  return {
    spec: 'chara_card_v3',
    data: {
      name: '  DaoYuan e\u0301  ',
      privateBody: '<script>never execute me</script>',
      character_book: {
        entries: [{
          id: 7,
          comment: '  worldbook marker  ',
          enabled: true,
          content: 'private worldbook body',
          extension: { nested: true },
        }],
      },
      extensions: {
        regex_scripts: [{
          id: regexId,
          scriptName: '  regex marker  ',
          disabled: true,
          findRegex: '/private/u',
          replaceString: 'private regex body',
        }],
      },
    },
  };
}

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

function emptyCard() {
  return {
    data: {
      name: 'Card',
      character_book: { entries: [] as unknown[] },
      extensions: { regex_scripts: [] as unknown[] },
    },
  };
}

describe('V1 local snapshot adapter', () => {
  it('reports complete content and Regex inspection without retired metadata coverage', () => {
    const coverage = {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: false,
      extensions: false,
      regexExecution: true,
      characterScripts: true,
      scriptExecution: true,
    };
    expect(isLocalSnapshotCoverageComplete(coverage)).toBe(true);
    for (const facet of [
      'primaryWorldbook', 'managedWorldbooks', 'characterRegexes',
      'globalRegexes', 'presetRegexes', 'regexExecution',
    ] as const) {
      expect(isLocalSnapshotCoverageComplete({ ...coverage, [facet]: false })).toBe(false);
    }
    expect(isLocalSnapshotCoverageComplete(LOCAL_FILE_SNAPSHOT_COVERAGE_V1)).toBe(false);
  });

  it('preserves the complete raw card and builds an immutable partial projection', () => {
    const snapshot = decodeLocalSnapshotBytes(encode(createCard()));

    expect(snapshot).toMatchObject({
      format: 'sillytavern-character-card-json',
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
      projection: {
        cardName: '  DaoYuan e\u0301  ',
        worldbooks: [{
          kind: 'worldbook',
          sourceIndex: 0,
          locator: {
            sourceId: 7,
            sourceName: '  worldbook marker  ',
          },
          enabled: true,
          diagnostics: [],
        }],
        regexes: [{
          kind: 'regex',
          sourceIndex: 0,
          locator: {
            sourceId: regexId,
            sourceName: '  regex marker  ',
          },
          enabled: false,
          diagnostics: [],
        }],
      },
      resourceUsage: {
        worldbookEntries: 1,
        regexEntries: 1,
        localEntries: 2,
      },
    });
    expect(snapshot.raw).toMatchObject({
      spec: 'chara_card_v3',
      data: {
        privateBody: '<script>never execute me</script>',
        character_book: {
          entries: [{ content: 'private worldbook body', extension: { nested: true } }],
        },
        extensions: {
          regex_scripts: [{ replaceString: 'private regex body' }],
        },
      },
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.projection.worldbooks)).toBe(true);
    expect(Object.isFrozen(snapshot.projection.worldbooks[0])).toBe(true);

    const rawData = snapshot.raw.data;
    expect(typeof rawData === 'object' && rawData !== null && Object.isFrozen(rawData)).toBe(true);
  });

  it('decodes browser File-compatible values without retaining file metadata', async () => {
    const source = encode(createCard());
    const snapshot = await decodeLocalSnapshotFile({
      size: source.byteLength,
      arrayBuffer: async () => source.buffer.slice(
        source.byteOffset,
        source.byteOffset + source.byteLength,
      ) as ArrayBuffer,
    });
    expect(snapshot.projection.cardName).toBe('  DaoYuan e\u0301  ');
    expect(snapshot).not.toHaveProperty('fileName');
  });

  it.each([
    ['missing card name', {
      data: {
        character_book: { entries: [] },
        extensions: { regex_scripts: [] },
      },
    }],
    ['missing Worldbook array', {
      data: {
        name: 'Card',
        character_book: {},
        extensions: { regex_scripts: [] },
      },
    }],
    ['invalid Regex array', {
      data: {
        name: 'Card',
        character_book: { entries: [] },
        extensions: { regex_scripts: null },
      },
    }],
  ])('rejects the whole card for unsupported root shape: %s', (_label, card) => {
    expect(() => decodeLocalSnapshotBytes(encode(card))).toThrow(expect.objectContaining({
      code: 'LOCAL_SNAPSHOT_CARD_INVALID',
      kind: 'schema',
    }));
  });

  it.each([
    ['no embedded Worldbook', { data: { name: 'Card', extensions: { regex_scripts: [] } } }],
    ['no scoped Regex', { data: { name: 'Card', character_book: { entries: [] }, extensions: {} } }],
    ['neither', { data: { name: 'Card' } }],
  ])('reads a SillyTavern card with %s as having none', (_label, card) => {
    const { projection } = decodeLocalSnapshotBytes(encode(card));

    expect(projection.worldbooks).toEqual([]);
    expect(projection.regexes).toEqual([]);
  });

  it('isolates malformed entries while preserving valid locator and switch facts', () => {
    const card = emptyCard();
    card.data.character_book.entries = [
      { id: 1, comment: 'valid', enabled: true },
      { id: -1, comment: 'bad locator', enabled: false },
      { id: 3, comment: 'missing switch' },
      null,
    ];
    card.data.extensions.regex_scripts = [
      { id: regexId, scriptName: 'valid', disabled: false },
      { id: regexId.toUpperCase(), scriptName: 'bad locator', disabled: true },
      // SillyTavern runs a script whose switch is absent or falsy.
      { id: regexId, scriptName: 'missing switch' },
      { id: regexId, scriptName: 'numeric switch', disabled: 0 },
      null,
    ];

    const snapshot = decodeLocalSnapshotBytes(encode(card));
    expect(snapshot.projection.worldbooks).toMatchObject([
      {
        kind: 'worldbook',
        sourceIndex: 0,
        locator: { sourceId: 1, sourceName: 'valid' },
        enabled: true,
        diagnostics: [],
      },
      {
        kind: 'worldbook',
        sourceIndex: 1,
        locator: null,
        enabled: false,
        diagnostics: [{ code: 'LOCAL_WORLDBOOK_LOCATOR_INVALID' }],
      },
      {
        kind: 'worldbook',
        sourceIndex: 2,
        locator: { sourceId: 3, sourceName: 'missing switch' },
        enabled: null,
        diagnostics: [{ code: 'LOCAL_WORLDBOOK_ENABLED_INVALID' }],
      },
      {
        kind: 'worldbook',
        sourceIndex: 3,
        locator: null,
        enabled: null,
        diagnostics: [
          { code: 'LOCAL_WORLDBOOK_LOCATOR_INVALID' },
          { code: 'LOCAL_WORLDBOOK_ENABLED_INVALID' },
        ],
      },
    ]);
    expect(snapshot.projection.regexes).toMatchObject([
      {
        kind: 'regex',
        sourceIndex: 0,
        locator: { sourceId: regexId, sourceName: 'valid' },
        enabled: true,
        diagnostics: [],
      },
      {
        kind: 'regex',
        sourceIndex: 1,
        locator: null,
        enabled: false,
        diagnostics: [{ code: 'LOCAL_REGEX_LOCATOR_INVALID' }],
      },
      {
        kind: 'regex',
        sourceIndex: 2,
        locator: { sourceId: regexId, sourceName: 'missing switch' },
        enabled: true,
        diagnostics: [],
      },
      {
        kind: 'regex',
        sourceIndex: 3,
        locator: { sourceId: regexId, sourceName: 'numeric switch' },
        enabled: true,
        diagnostics: [],
      },
      {
        kind: 'regex',
        sourceIndex: 4,
        locator: null,
        enabled: null,
        diagnostics: [
          { code: 'LOCAL_REGEX_LOCATOR_INVALID' },
          { code: 'LOCAL_REGEX_ENABLED_INVALID' },
        ],
      },
    ]);
    expect(snapshot.raw).toMatchObject({
      data: {
        character_book: { entries: [expect.anything(), expect.anything(), expect.anything(), null] },
      },
    });
  });

  it('accepts exactly 4,096 combined entries', () => {
    const card = emptyCard();
    card.data.character_book.entries = Array.from({ length: 2_048 }, (_, id) => ({
      id,
      comment: `worldbook-${id}`,
      enabled: true,
    }));
    card.data.extensions.regex_scripts = Array.from({ length: 2_048 }, () => ({
      id: regexId,
      scriptName: 'regex',
      disabled: false,
    }));

    expect(decodeLocalSnapshotBytes(encode(card)).resourceUsage.localEntries)
      .toBe(LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries);
  });

  it('counts raw array slots and rejects entry 4,097 before per-entry projection', () => {
    const card = emptyCard();
    card.data.character_book.entries = Array.from({ length: 4_097 }, () => null);

    expect(() => decodeLocalSnapshotBytes(encode(card))).toThrow(expect.objectContaining({
      code: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
      kind: 'resource-limit',
      resourceViolation: {
        resource: 'local-entries',
        limit: 4_096,
        actual: 4_097,
        stage: 'json-structure',
      },
    }));
  });

  it('does not expose private input values through stable decode errors or diagnostics', () => {
    const card = createCard();
    card.data.character_book.entries[0].id = -1;
    const snapshot = decodeLocalSnapshotBytes(encode(card));
    const publicDiagnostics = JSON.stringify(
      snapshot.projection.worldbooks[0]?.diagnostics,
    );
    expect(publicDiagnostics).not.toContain('DaoYuan');
    expect(publicDiagnostics).not.toContain('worldbook marker');
    expect(publicDiagnostics).not.toContain('private worldbook body');
  });
});
