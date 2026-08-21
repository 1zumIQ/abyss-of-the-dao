import {
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV1,
  workshopTavernSnapshotSchemaV1,
  type WorkshopTavernRegexV1,
  type WorkshopTavernSnapshotV1,
  type WorkshopTavernWorldbookEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import { decodeBoundedLocalJsonBytes, type LocalJsonObject } from './bounded-json';
import { LocalSnapshotDecodeError } from './errors';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';
import type {
  LocalCardProjectionV1,
  LocalRegexProjectionV1,
  LocalSnapshotV1,
  LocalWorldbookProjectionV1,
} from './local-snapshot';

const textEncoder = new TextEncoder();

const worldbookPosition = Object.freeze({
  before_character_definition: 0,
  after_character_definition: 1,
  before_author_note: 2,
  after_author_note: 3,
  at_depth: 4,
  before_example_messages: 5,
  after_example_messages: 6,
  outlet: 7,
} as const);

const worldbookRole = Object.freeze({
  system: 0,
  user: 1,
  assistant: 2,
} as const);

const secondaryLogic = Object.freeze({
  and_any: 0,
  not_all: 1,
  not_any: 2,
  and_all: 3,
} as const);

function freezeTree<Value>(value: Value): Readonly<Value> {
  if (typeof value !== 'object' || value === null) return value;
  const pending: object[] = [value];
  const visited = new WeakSet<object>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);
    for (const nested of Object.values(
      current as Readonly<Record<string, unknown>>,
    )) {
      if (typeof nested === 'object' && nested !== null) pending.push(nested);
    }
    Object.freeze(current);
  }
  return value;
}

/**
 * Compatibility body used only by the existing content-diff workspace.
 * Built-in identity never hashes this lossy shape; it uses contentIdentity.
 */
function toCompatibilityWorldbookRecord(
  entry: WorkshopTavernWorldbookEntryV1,
): LocalJsonObject {
  const position = worldbookPosition[entry.position.type];
  return {
    id: entry.uid,
    keys: [...entry.strategy.keys],
    secondary_keys: [...entry.strategy.keysSecondary.keys],
    comment: entry.name,
    content: entry.content,
    constant: entry.strategy.type === 'constant',
    selective: entry.strategy.type === 'selective',
    insertion_order: entry.position.order,
    enabled: entry.enabled,
    position: position === 0 ? 'before_char' : 'after_char',
    use_regex: true,
    extensions: {
      position,
      exclude_recursion: entry.recursion.preventIncoming,
      display_index: entry.uid,
      probability: entry.probability,
      useProbability: true,
      depth: entry.position.depth,
      selectiveLogic: secondaryLogic[entry.strategy.keysSecondary.logic],
      outlet_name: entry.position.type === 'outlet' ? entry.name : '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: entry.recursion.preventOutgoing,
      delay_until_recursion: entry.recursion.delayUntil ?? false,
      scan_depth: entry.strategy.scanDepth === 'same_as_global'
        ? null
        : entry.strategy.scanDepth,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: worldbookRole[entry.position.role],
      vectorized: entry.strategy.type === 'vectorized',
      sticky: entry.effect.sticky,
      cooldown: entry.effect.cooldown,
      delay: entry.effect.delay,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function toRegexPlacements(regex: WorkshopTavernRegexV1): number[] {
  const placements: number[] = [];
  if (regex.source.userInput) placements.push(1);
  if (regex.source.aiOutput) placements.push(2);
  if (regex.source.slashCommand) placements.push(3);
  if (regex.source.worldInfo) placements.push(5);
  if (regex.source.reasoning) placements.push(6);
  return placements;
}

function toCompatibilityRegexRecord(
  regex: WorkshopTavernRegexV1,
): LocalJsonObject {
  return {
    id: regex.id,
    scriptName: regex.scriptName,
    disabled: !regex.enabled,
    runOnEdit: regex.runOnEdit,
    findRegex: regex.findRegex,
    trimStrings: [...regex.trimStrings],
    replaceString: regex.replaceString,
    placement: toRegexPlacements(regex),
    substituteRegex: 0,
    minDepth: regex.minDepth,
    maxDepth: regex.maxDepth,
    markdownOnly: regex.destination.display,
    promptOnly: regex.destination.prompt,
  };
}

function projectWorldbook(
  entry: WorkshopTavernWorldbookEntryV1,
  sourceIndex: number,
): LocalWorldbookProjectionV1 {
  return Object.freeze({
    kind: 'worldbook',
    sourceIndex,
    locator: Object.freeze({
      sourceId: entry.uid,
      sourceName: entry.name,
    }),
    enabled: entry.enabled,
    contentIdentity: Object.freeze({
      kind: 'tavern-observable',
      value: projectWorkshopTavernWorldbookObservableV1(entry),
    }),
    diagnostics: Object.freeze([]),
  });
}

function projectRegex(
  regex: WorkshopTavernRegexV1,
  sourceIndex: number,
): LocalRegexProjectionV1 {
  return Object.freeze({
    kind: 'regex',
    sourceIndex,
    locator: Object.freeze({
      sourceId: regex.id,
      sourceName: regex.scriptName,
    }),
    enabled: regex.enabled,
    contentIdentity: Object.freeze({
      kind: 'tavern-observable',
      value: projectWorkshopTavernRegexObservableV1(regex),
    }),
    diagnostics: Object.freeze([]),
  });
}

/**
 * Creates the Worker-owned local snapshot directly from the bounded Tavern
 * protocol. It never serializes a reverse-engineered character-card document
 * for built-in content identity.
 */
export function createLocalSnapshotFromWorkshopTavern(
  input: unknown,
): LocalSnapshotV1 {
  const snapshot: WorkshopTavernSnapshotV1 =
    workshopTavernSnapshotSchemaV1.parse(input);
  return createLocalSnapshotFromVerifiedWorkshopTavern(snapshot);
}

/**
 * Builds the Worker-owned projection from the snapshot already decoded from
 * canonical transferable bytes. Keeping this seam typed avoids a second Zod
 * clone on the memory-sensitive Tavern ingress path.
 */
export function createLocalSnapshotFromVerifiedWorkshopTavern(
  snapshot: WorkshopTavernSnapshotV1,
): LocalSnapshotV1 {
  const localEntries = snapshot.worldbookEntries.length
    + snapshot.regexes.length
    + snapshot.externalRegexes.length;
  if (localEntries > LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
      'Tavern snapshot exceeds the combined entry limit',
      {
        resourceViolation: {
          resource: 'local-entries',
          limit: LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries,
          actual: localEntries,
          stage: 'json-structure',
        },
      },
    );
  }

  const inspected = decodeBoundedLocalJsonBytes(
    textEncoder.encode(JSON.stringify(snapshot)),
  );
  const worldbookRecords = snapshot.worldbookEntries.map(({ entry }) => (
    toCompatibilityWorldbookRecord(entry)
  ));
  const regexRecords = snapshot.regexes.map(({ regex }) => (
    toCompatibilityRegexRecord(regex)
  ));
  const raw = freezeTree({
    data: {
      name: snapshot.cardName,
      character_book: { entries: worldbookRecords },
      extensions: { regex_scripts: regexRecords },
    },
  }) as LocalJsonObject;
  const projection: LocalCardProjectionV1 = Object.freeze({
    cardName: snapshot.cardName,
    worldbooks: Object.freeze(snapshot.worldbookEntries.map(
      ({ entry }, index) => projectWorldbook(entry, index),
    )),
    regexes: Object.freeze(snapshot.regexes.map(
      ({ regex }, index) => projectRegex(regex, index),
    )),
  });

  return Object.freeze({
    format: 'workshop-tavern-snapshot',
    coverage: freezeTree(snapshot.coverage),
    environment: freezeTree(snapshot.environment),
    externalRegexes: freezeTree(snapshot.externalRegexes),
    raw,
    projection,
    resourceUsage: Object.freeze({
      ...inspected.resourceUsage,
      worldbookEntries: snapshot.worldbookEntries.length,
      regexEntries: snapshot.regexes.length + snapshot.externalRegexes.length,
      localEntries,
    }),
    tavern: Object.freeze({
      snapshotId: snapshot.snapshotId,
      installation: snapshot.installation === null
        ? null
        : freezeTree(snapshot.installation),
      diagnostics: freezeTree(snapshot.diagnostics),
      worldbookSources: Object.freeze(snapshot.worldbookEntries.map((entry) => (
        Object.freeze({
          sourceId: entry.sourceId,
          source: entry.source,
        })
      ))),
      regexSources: Object.freeze(snapshot.regexes.map(({ sourceId }) => (
        Object.freeze({ sourceId })
      ))),
    }),
  });
}
