import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import {
  countWorkshopTavernSnapshotRecords,
  measureWorkshopTavernSnapshotBytes,
  normalizeWorkshopTavernSnapshot,
  projectVerifiedTavernRegex,
  projectVerifiedTavernWorldbook,
  workshopTavernUnusableRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernObservedWorldbookEntryV2,
  type WorkshopTavernSnapshotV4,
} from '@daoyuan/domain/tavern';

import type { LocalJsonObject } from './bounded-json';
import type {
  LocalCardProjectionV1,
  LocalExternalRegexV1,
  LocalRegexProjectionV1,
  LocalScriptProjectionV1,
  LocalSnapshotV1,
  LocalWorldbookProjectionV1,
} from './local-snapshot';
import {
  capturedHostPositionsV1,
  projectLocalCharacterScriptsV1,
  resolveLocalRegexEffectiveEnabledV1,
} from './local-snapshot';
import { projectWorkshopTavernObservableToCompatibilityContentV1 } from './tavern-content-compatibility';

/** Card-shaped records for restore/edit. Scripts already carry the native Helper body. */
export function tavernCompatibilityRecord(
  projection: LocalWorldbookProjectionV1 | LocalRegexProjectionV1 | LocalScriptProjectionV1,
): LocalJsonObject {
  if (projection.kind === 'script') {
    return Object.freeze({ type: 'script', ...projection.contentIdentity.value }) as LocalJsonObject;
  }
  const { locator, enabled, contentIdentity } = projection;
  if (!locator || enabled === null || contentIdentity.kind !== 'tavern-observable') {
    throw new TypeError('Missing verified Tavern entry projection');
  }
  const content = projectWorkshopTavernObservableToCompatibilityContentV1(contentIdentity.value);
  return deepFreeze(projection.kind === 'worldbook'
    ? { id: locator.sourceId, comment: locator.sourceName, enabled, ...content }
    : { id: locator.sourceId, scriptName: locator.sourceName, disabled: !enabled, ...content });
}

/** Keep the card compatibility view available to explicit callers without retaining a second tree. */
function compatibilityCard(projection: LocalCardProjectionV1): LocalJsonObject {
  return deepFreeze({
    data: {
      name: projection.cardName,
      character_book: { entries: projection.worldbooks.map(tavernCompatibilityRecord) },
      extensions: {
        regex_scripts: projection.regexes.map(tavernCompatibilityRecord),
        tavern_helper: { scripts: projection.scripts.map(tavernCompatibilityRecord) },
      },
    },
  }) as LocalJsonObject;
}

function projectWorldbook(
  entry: WorkshopTavernObservedWorldbookEntryV2,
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
      value: projectVerifiedTavernWorldbook(entry),
    }),
    diagnostics: Object.freeze([]),
  });
}

function projectRegex(
  regex: WorkshopTavernObservedRegexV1,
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
      value: projectVerifiedTavernRegex(regex),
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
  const worldbooks = snapshot.worldbookEntries.map(({ entry }, index) => projectWorldbook(entry, index));
  const regexes = snapshot.regexes.map(({ regex }, index) => (
    projectRegex(regex, index, snapshot.environment.regexExecution)
  ));
  const scripts = projectLocalCharacterScriptsV1(
    snapshot.scripts.map(({ script }) => deepFreeze(script)),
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
    coverage: deepFreeze(snapshot.coverage),
    environment: deepFreeze(snapshot.environment),
    externalRegexes,
    get raw(): LocalJsonObject { return compatibilityCard(this.projection); },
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
        : deepFreeze(snapshot.installation),
      componentSelection: snapshot.componentSelection === null
        ? null
        : deepFreeze(snapshot.componentSelection),
      diagnostics: deepFreeze(snapshot.diagnostics),
      unusableItems: deepFreeze(snapshot.unusableItems),
      worldbookSources: Object.freeze(snapshot.worldbookEntries.map((entry) => (
        Object.freeze({
          sourceId: entry.sourceId,
          source: entry.source,
          managed: entry.managed === null ? null : deepFreeze(entry.managed),
        })
      ))),
      regexSources: Object.freeze(snapshot.regexes.map(({ sourceId, managed }) => (
        Object.freeze({ sourceId, managed: managed === null ? null : deepFreeze(managed) })
      ))),
      scriptSources: Object.freeze(snapshot.scripts.map(({ sourceId, managed }) => (
        Object.freeze({ sourceId, managed: managed === null ? null : deepFreeze(managed) })
      ))),
    }),
  });
}
