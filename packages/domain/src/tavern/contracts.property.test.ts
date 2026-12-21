import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytes,
  formatWorkshopManagedEntryMarkerV1,
  measureWorkshopTavernSnapshotBytes,
  normalizeWorkshopTavernSnapshot,
  parseWorkshopManagedEntryMarkerV1,
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernWorldbookObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernObservableHashPayloadV1,
  type WorkshopManagedEntryMarkerV1,
} from './contracts';

// Text with what each invariant is sensitive to: brackets and `#` for the
// marker grammar, CR/LF and composable characters for fingerprints, escapes
// and astral characters for canonical byte counts.
const textArb = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.constantFrom('', '#', ']', '[', '][', 'a#b', 'é', 'é', '가', '가', 'Å', 'Å',
    '\r\n', '\r', '\n', ' ', '"\\', '\u0000', '\u{1F600}', '林雪'),
);
const joinedTextArb = fc.array(textArb, { maxLength: 6 }).map((parts) => parts.join(''));

describe('Workshop managed entry markers', () => {
  const identifierArb = joinedTextArb.filter((value) => (
    value.length > 0 && value.length <= 256 && value === value.trim() && !/[\p{Cc}\p{Cs}]/u.test(value)
  ));
  const markerArb: fc.Arbitrary<WorkshopManagedEntryMarkerV1> = fc.record({
    title: joinedTextArb.filter((value) => value.length > 0 && !value.includes('[') && !value.includes(']')),
    packageType: fc.constantFrom('mod' as const, 'dlc' as const),
    local: identifierArb,
    version: identifierArb,
    artifactSha256Prefix: fc.stringMatching(/^[0-9a-f]{16}$/u),
    entryId: identifierArb,
  }).map(({ local, ...marker }) => ({ ...marker, packageId: `${marker.packageType}:${local}` }));

  function formatted(marker: WorkshopManagedEntryMarkerV1): string | null {
    try {
      return formatWorkshopManagedEntryMarkerV1(marker);
    } catch {
      return null;
    }
  }

  it('reads back every marker it formats, and formats only markers it can read back', () => {
    fc.assert(
      fc.property(markerArb, (marker) => {
        const text = formatted(marker);
        if (text === null) return;
        expect(parseWorkshopManagedEntryMarkerV1(text)).toEqual(marker);
      }),
      { numRuns: 300, seed: 20261229 },
    );
  });

  it('formats a parsed marker into a text that parses to the same marker', () => {
    const segmentArb = fc.oneof(textArb, fc.constantFrom('MOD', 'mod', 'Dlc', 'mod:a', 'dlc:b', '1.0.0',
      'mod:a#0123456789abcdef', 'entry_1'));
    fc.assert(
      fc.property(fc.array(segmentArb, { minLength: 5, maxLength: 5 }), (segments) => {
        const parsed = parseWorkshopManagedEntryMarkerV1(segments.map((segment) => `[${segment}]`).join(''));
        if (parsed === null) return;
        expect(parseWorkshopManagedEntryMarkerV1(formatWorkshopManagedEntryMarkerV1(parsed))).toEqual(parsed);
      }),
      { numRuns: 300, seed: 20261230 },
    );
  });
});

function worldbookEntry(overrides: Readonly<{
  content: string;
  type: 'constant' | 'selective' | 'vectorized';
  keys: readonly string[];
  delayUntil: number | null;
  group: string;
}>) {
  return {
    uid: 1,
    name: 'Observed entry',
    enabled: true,
    strategy: {
      type: overrides.type,
      keys: [...overrides.keys],
      keysSecondary: { logic: 'and_any' as const, keys: [...overrides.keys].reverse() },
      scanDepth: 'same_as_global' as const,
    },
    position: { type: 'at_depth' as const, role: 'system' as const, depth: 4, order: 100 },
    content: overrides.content,
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: true, delayUntil: overrides.delayUntil },
    effect: { sticky: null, cooldown: 2, delay: null },
    outletName: '', group: overrides.group, groupOverride: false, groupWeight: 100,
    useGroupScoring: 'same_as_global' as const, matchWholeWords: null,
    caseSensitive: null, automationId: '', matchPersonaDescription: false,
    matchCharacterDescription: false, matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false, matchScenario: false, matchCreatorNotes: false,
    triggers: [], ignoreBudget: false,
  };
}

const lineArb = fc.array(fc.constantFrom('é', 'é', '가', '가', 'Å', 'Å', 'x', ' ', '林'), { maxLength: 4 })
  .map((parts) => parts.join(''));
const entryArb = fc.record({
  lines: fc.array(lineArb, { minLength: 1, maxLength: 4 }),
  type: fc.constantFrom('constant' as const, 'selective' as const, 'vectorized' as const),
  keys: fc.array(textArb, { maxLength: 3 }),
  delayUntil: fc.option(fc.integer({ min: 1, max: 9 }), { nil: null }),
  group: textArb,
});

function variantEntry(
  lines: readonly string[],
  breaks: readonly ('\n' | '\r\n' | '\r')[],
  decomposed: boolean,
  rest: Omit<Parameters<typeof worldbookEntry>[0], 'content'>,
) {
  const content = lines.map((line, index) => {
    const text = decomposed ? line.normalize('NFD') : line.normalize('NFC');
    if (index === lines.length - 1) return text;
    // A lone CR directly before the LF of the next break would be one CRLF break.
    const lineBreak = breaks[index] === '\r' && lines[index + 1] === '' ? '\r\n' : breaks[index]!;
    return text + lineBreak;
  }).join('');
  return worldbookEntry({ ...rest, content });
}

describe('Tavern observable fingerprints', () => {
  it('fingerprint the same Worldbook body for any line endings and Unicode composition, without changing the entry', () => {
    const breakArb = fc.array(fc.constantFrom('\n' as const, '\r\n' as const, '\r' as const), { minLength: 4, maxLength: 4 });
    fc.assert(
      fc.property(entryArb, breakArb, fc.boolean(), ({ lines, ...rest }, breaks, decomposed) => {
        const reference = projectWorkshopTavernWorldbookObservableV1(
          variantEntry(lines, ['\n', '\n', '\n', '\n'], false, rest),
        );
        const variant = projectWorkshopTavernWorldbookObservableV1(variantEntry(lines, breaks, decomposed, rest));
        const variantCopy = structuredClone(variant);

        const payload = workshopTavernObservableHashPayloadV1(variant);
        expect(payload).toEqual(workshopTavernObservableHashPayloadV1(reference));
        expect(workshopTavernObservableHashPayloadV1(payload.entry)).toEqual(payload);
        expect(variant).toEqual(variantCopy);
      }),
      { numRuns: 200, seed: 20261231 },
    );
  });

  it('projects an observed Worldbook entry to the shipped V1 observable the same way directly or through V2', () => {
    fc.assert(
      fc.property(entryArb, fc.boolean(), ({ lines, ...rest }, asV1) => {
        const observed = worldbookEntry({ ...rest, content: lines.join('\n') });
        const input = asV1
          ? (({ outletName: _o, group: _g, groupOverride: _go, groupWeight: _gw, useGroupScoring: _u,
            matchWholeWords: _m, caseSensitive: _c, automationId: _a, matchPersonaDescription: _p,
            matchCharacterDescription: _cd, matchCharacterPersonality: _cp, matchCharacterDepthPrompt: _dp,
            matchScenario: _s, matchCreatorNotes: _n, triggers: _t, ignoreBudget: _i, ...v1 }) => v1)(observed)
          : observed;
        expect(projectWorkshopTavernObservableV2ToV1(projectWorkshopTavernWorldbookObservableV2(input)))
          .toEqual(projectWorkshopTavernWorldbookObservableV1(input));
      }),
      { numRuns: 150, seed: 20261232 },
    );
  });
});

describe('Tavern snapshot bytes', () => {
  const regexArb = fc.record({ findRegex: joinedTextArb, replaceString: joinedTextArb, scriptName: textArb });
  // No installation, one recording no replacement (both written as Envelope
  // v6, which adds a member) and one recording replacements (v7).
  const installationArb = fc.oneof(
    fc.constant(null),
    fc.array(fc.constantFrom('daoyuan.regex.a', 'daoyuan.worldbook.b', 'daoyuan.character.c'), {
      maxLength: 3,
    }).map((targets) => ({
      installationId: '01234567-89ab-4cde-8f01-23456789abcd',
      revision: 1,
      registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
      planHash: 'b'.repeat(64),
      packages: [],
      replacements: [...new Set(targets)].map((entryId, index) => ({
        target: { packageId: 'daoyuan.core', entryId },
        kind: 'regex',
        ownerVersion: '5.6.0',
        declarations: [{ packageId: 'dlc:daoyuan.workshop_character_pool', version: '5.6.0', entryId: `entry_${index}` }],
      })),
    })),
  );
  const snapshotArb = fc.record({
    entries: fc.array(entryArb, { maxLength: 3 }),
    regexes: fc.array(regexArb, { maxLength: 3 }),
    cardName: textArb,
    installation: installationArb,
  }).map(({ entries, regexes, cardName, installation }) => normalizeWorkshopTavernSnapshot({
    snapshotId: 'snapshot_0123456789',
    cardName,
    installation,
    worldbookEntries: entries.map(({ lines, ...rest }, index) => ({
      sourceId: `source_w${index.toString().padStart(8, '0')}`,
      source: 'primary',
      managed: null,
      entry: { ...worldbookEntry({ ...rest, content: lines.join('\r\n') }), uid: index },
    })),
    regexes: regexes.map((regex, index) => ({
      sourceId: `source_r${index.toString().padStart(8, '0')}`,
      managed: null,
      regex: {
        id: `11111111-1111-4111-8111-11111111111${index}`,
        scriptName: regex.scriptName,
        enabled: true,
        findRegex: regex.findRegex,
        replaceString: regex.replaceString,
        trimStrings: [],
        source: { userInput: true, aiOutput: true, slashCommand: false, worldInfo: false, reasoning: false },
        destination: { display: false, prompt: true },
        runOnEdit: false,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      },
    })),
    externalRegexes: [],
    scripts: [],
    unusableItems: [],
    coverage: { primaryWorldbook: true, managedWorldbooks: true, characterRegexes: true,
      globalRegexes: false, presetRegexes: false, runtime: false, extensions: false,
      regexExecution: false, characterScripts: false, scriptExecution: false },
    environment: { runtime: null, extensions: [], regexExecution: null, scriptExecution: null },
    diagnostics: [],
  }));

  it('measures exactly the bytes the writer emits, and the reader reads them back unchanged', () => {
    fc.assert(
      fc.property(snapshotArb, (snapshot) => {
        const bytes = encodeWorkshopTavernSnapshotBytes(snapshot);
        expect(measureWorkshopTavernSnapshotBytes(snapshot)).toBe(bytes.byteLength);
        expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(snapshot);
      }),
      { numRuns: 100, seed: 20261233 },
    );
  });
});
