import {
  countWorkshopTavernSnapshotRecords,
  measureWorkshopTavernSnapshotBytes,
  normalizeWorkshopTavernSnapshot,
  projectWorkshopTavernRegexObservableV2,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernUnusableRegexSchemaV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernObservedWorldbookEntryV2,
  type WorkshopTavernSnapshotV4,
} from '@daoyuan/domain/tavern';

import type { LocalJsonObject } from './bounded-json';
import type {
  LocalCardProjectionV1,
  LocalExternalRegexV1,
  LocalRegexProjectionV1,
  LocalSnapshotV1,
  LocalWorldbookProjectionV1,
} from './local-snapshot';
import {
  capturedHostPositionsV1,
  projectLocalCharacterScriptsV1,
  resolveLocalRegexEffectiveEnabledV1,
} from './local-snapshot';
import {
  projectWorkshopTavernObservableToCompatibilityContentV1,
} from './tavern-content-compatibility';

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
 * Compatibility body used only by the existing restore/edit workspace.
 * Current equality and built-in identity never use this lossy shape; both use
 * contentIdentity at their owning versioned boundary.
 */
function toCompatibilityWorldbookRecord(
  entry: WorkshopTavernObservedWorldbookEntryV2,
  observable: WorkshopTavernObservableEntryV2,
): LocalJsonObject {
  return {
    id: entry.uid,
    comment: entry.name,
    enabled: entry.enabled,
    ...projectWorkshopTavernObservableToCompatibilityContentV1(observable),
  };
}

function toCompatibilityRegexRecord(
  regex: WorkshopTavernObservedRegexV1,
  observable: WorkshopTavernObservableEntryV2,
): LocalJsonObject {
  return {
    id: regex.id,
    scriptName: regex.scriptName,
    disabled: !regex.enabled,
    ...projectWorkshopTavernObservableToCompatibilityContentV1(observable),
  };
}

function projectWorldbook(
  entry: WorkshopTavernObservedWorldbookEntryV2,
  observable: WorkshopTavernObservableEntryV2,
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
      value: observable,
    }),
    diagnostics: Object.freeze([]),
  });
}

function projectRegex(
  regex: WorkshopTavernObservedRegexV1,
  observable: WorkshopTavernObservableEntryV2,
  sourceIndex: number,
  execution: WorkshopTavernSnapshotV4['environment']['regexExecution'],
): LocalRegexProjectionV1 {
  return Object.freeze({
    kind: 'regex',
    sourceIndex,
    locator: Object.freeze({
      sourceId: regex.id,
      sourceName: regex.scriptName,
    }),
    enabled: regex.enabled,
    effectiveEnabled: resolveLocalRegexEffectiveEnabledV1(
      regex.enabled,
      'character',
      execution,
    ),
    contentIdentity: Object.freeze({
      kind: 'tavern-observable',
      value: observable,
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
  const snapshot = normalizeWorkshopTavernSnapshot(input);
  return createLocalSnapshotFromVerifiedWorkshopTavern(snapshot, measureWorkshopTavernSnapshotBytes(snapshot));
}

/**
 * Builds the Worker-owned projection from the snapshot already decoded from
 * canonical transferable bytes. Keeping this seam typed avoids a second Zod
 * clone on the memory-sensitive Tavern ingress path.
 */
export function createLocalSnapshotFromVerifiedWorkshopTavern(
  snapshot: WorkshopTavernSnapshotV4,
  transferredBytes: number,
): LocalSnapshotV1 {
  const localEntries = countWorkshopTavernSnapshotRecords(snapshot);
  const worldbookRecords: LocalJsonObject[] = [];
  const worldbooks = snapshot.worldbookEntries.map(({ entry }, index) => {
    const observable = projectWorkshopTavernWorldbookObservableV2(entry);
    worldbookRecords.push(toCompatibilityWorldbookRecord(entry, observable));
    return projectWorldbook(entry, observable, index);
  });
  const regexRecords: LocalJsonObject[] = [];
  const regexes = snapshot.regexes.map(({ regex }, index) => {
    const observable = projectWorkshopTavernRegexObservableV2(regex);
    regexRecords.push(toCompatibilityRegexRecord(regex, observable));
    return projectRegex(regex, observable, index, snapshot.environment.regexExecution);
  });
  // The captured top-level scripts in Helper's native shape, which a card
  // file of the same character carries in the same extension field.
  const scriptRecords = snapshot.scripts.map(({ script }) => ({ type: 'script', ...script }));
  const raw = freezeTree({
    data: {
      name: snapshot.cardName,
      character_book: { entries: worldbookRecords },
      extensions: {
        regex_scripts: regexRecords,
        tavern_helper: { scripts: scriptRecords },
      },
    },
  }) as LocalJsonObject;
  const scripts = projectLocalCharacterScriptsV1(
    snapshot.scripts.map(({ script }) => script),
    snapshot.environment.scriptExecution,
  );
  const projection: LocalCardProjectionV1 = Object.freeze({
    cardName: snapshot.cardName,
    worldbooks: Object.freeze(worldbooks),
    regexes: Object.freeze(regexes),
    scripts,
  });
  // Each external collection in host order, its unusable items included.
  const externalRegexes = Object.freeze((['global', 'preset'] as const).flatMap((scope) => {
    const collection = scope === 'global' ? 'globalRegexes' : 'presetRegexes';
    const captured = snapshot.externalRegexes.filter((external) => external.scope === scope);
    const positions = capturedHostPositionsV1(captured.length, snapshot.unusableItems, collection);
    return [
      ...captured.map(({ regex }, index) => ({
        position: positions[index]!, id: regex.id, name: regex.scriptName, enabled: regex.enabled,
      })),
      ...snapshot.unusableItems.flatMap((item) => (
        item.scope !== 'primaryWorldbook' && item.scope === collection
          ? [{ position: item.position, id: item.id, name: item.name, enabled: item.enabled }]
          : []
      )),
    ]
      .sort((left, right) => left.position - right.position)
      .map(({ position, id, name, enabled }): LocalExternalRegexV1 => Object.freeze({
        scope,
        position,
        id,
        name,
        effectiveEnabled: resolveLocalRegexEffectiveEnabledV1(
          enabled,
          scope,
          snapshot.environment.regexExecution,
        ),
      }));
  }));

  return Object.freeze({
    scriptIssues: snapshot.diagnostics.flatMap(notice => {
      if (notice.code !== 'third-party-scripts-unreadable') return [];
      const item = workshopTavernUnusableRegexSchemaV1.safeParse(notice);
      if (!item.success) return [];
      const { id, name, position, enabled } = item.data;
      return [{ id, name, position, enabled }];
    }),
    format: 'workshop-tavern-snapshot',
    coverage: freezeTree(snapshot.coverage),
    environment: freezeTree(snapshot.environment),
    externalRegexes,
    raw,
    projection,
    resourceUsage: Object.freeze({
      utf8Bytes: transferredBytes,
      worldbookEntries: snapshot.worldbookEntries.length,
      regexEntries: snapshot.regexes.length + snapshot.externalRegexes.length,
      scriptEntries: snapshot.scripts.length,
      localEntries,
    }),
    tavern: Object.freeze({
      snapshotId: snapshot.snapshotId,
      installation: snapshot.installation === null
        ? null
        : freezeTree(snapshot.installation),
      componentSelection: snapshot.componentSelection === null
        ? null
        : freezeTree(snapshot.componentSelection),
      diagnostics: freezeTree(snapshot.diagnostics),
      unusableItems: freezeTree(snapshot.unusableItems),
      worldbookSources: Object.freeze(snapshot.worldbookEntries.map((entry) => (
        Object.freeze({
          sourceId: entry.sourceId,
          source: entry.source,
          managed: entry.managed === null ? null : freezeTree(entry.managed),
        })
      ))),
      regexSources: Object.freeze(snapshot.regexes.map(({ sourceId, managed }) => (
        Object.freeze({ sourceId, managed: managed === null ? null : freezeTree(managed) })
      ))),
      scriptSources: Object.freeze(snapshot.scripts.map(({ sourceId, managed }) => (
        Object.freeze({ sourceId, managed: managed === null ? null : freezeTree(managed) })
      ))),
    }),
  });
}
