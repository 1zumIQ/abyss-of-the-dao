import { type WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';
import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernAdapterEffect,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernOwnershipScan,
  WorkshopTavernReadFreshness,
  WorkshopTavernExternalRegexCollection,
  WorkshopTavernWorldbookProjection,
  WorkshopTavernWorldbookEnabledChange,
  WorkshopTavernWriteResult,
} from '../../adapters';
import { WorkshopTavernMutationConflictError } from '../../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  type WorkshopTavernHostWorldbookEntry,
} from '../../domain';
import { fromAsync } from '../../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';


function isPlainFixtureObject(value: object): value is Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null)
    && typeof (value as { toJSON?: unknown }).toJSON !== 'function';
}

/**
 * A read result as a host returns it: fresh arrays and plain objects the
 * controller may change freely. Strings are immutable and therefore shared;
 * `structuredClone` would copy each one, hundreds of megabytes per capture of
 * the capacity fixtures. Anything other than plain data is cloned as before.
 */
function cloneFixture<Value>(value: Value): Value {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneFixture) as Value;
  if (!isPlainFixtureObject(value)) return structuredClone(value);
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const item = cloneFixture(value[key]);
    if (key === '__proto__') {
      Object.defineProperty(copy, key, { value: item, enumerable: true, writable: true, configurable: true });
    } else copy[key] = item;
  }
  return copy as Value;
}

const omittedJson = Symbol('omitted JSON member');
/** Thrown to fall back to serialized comparison; never escapes `sameFixtureJson`. */
const unplainJson = new TypeError('Fixture value is not plain JSON data');

/** A JSON leaf as `JSON.stringify` writes it; containers are returned as they are. */
function jsonLeaf(value: unknown): unknown {
  switch (typeof value) {
    case 'undefined': case 'function': case 'symbol': return omittedJson;
    case 'number': return Number.isFinite(value) ? value : null;
    case 'bigint': throw unplainJson;
    case 'object':
      if (value === null || Array.isArray(value)) return value;
      if (!isPlainFixtureObject(value)) throw unplainJson;
      return value;
    default: return value;
  }
}

function sameJsonLeaf(left: unknown, right: unknown): boolean {
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) {
    return left === right;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      const leftItem = jsonLeaf(left[index]);
      const rightItem = jsonLeaf(right[index]);
      if (!sameJsonLeaf(leftItem === omittedJson ? null : leftItem, rightItem === omittedJson ? null : rightItem)) {
        return false;
      }
    }
    return true;
  }
  // Members are written in key order, without the omitted ones.
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const rightKeys = Object.keys(rightRecord);
  let rightIndex = 0;
  for (const key of Object.keys(leftRecord)) {
    const leftItem = jsonLeaf(leftRecord[key]);
    if (leftItem === omittedJson) continue;
    let rightKey: string | undefined;
    let rightItem: unknown = omittedJson;
    while (rightItem === omittedJson) {
      if (rightIndex === rightKeys.length) return false;
      rightKey = rightKeys[rightIndex++]!;
      rightItem = jsonLeaf(rightRecord[rightKey]);
    }
    if (key !== rightKey || !sameJsonLeaf(leftItem, rightItem)) return false;
  }
  for (; rightIndex < rightKeys.length; rightIndex += 1) {
    if (jsonLeaf(rightRecord[rightKeys[rightIndex]!]) !== omittedJson) return false;
  }
  return true;
}

/**
 * `JSON.stringify(left) === JSON.stringify(right)`, compared member by member
 * so that the capacity fixtures do not serialize their content again.
 */
export function sameFixtureJson(left: unknown, right: unknown): boolean {
  try {
    return sameJsonLeaf(jsonLeaf(left), jsonLeaf(right));
  } catch (error) {
    if (error !== unplainJson) throw error;
    return JSON.stringify(left) === JSON.stringify(right);
  }
}

type FixtureWorldbook = FakeAdapter['state']['worldbooks'][number];

/** The stored book still matches the raw book the apply preflight captured. */
function matchesCapturedFingerprint(stored: FixtureWorldbook, expected: WorkshopTavernWorldbookProjection): boolean {
  if (expected.rawFingerprint === undefined) return false;
  return stored.rawFingerprint === undefined
    ? sameFixtureJson(stored.entries, JSON.parse(expected.rawFingerprint))
    : stored.rawFingerprint === expected.rawFingerprint;
}

export class FakeAdapter implements WorkshopTavernAdapter {
  readonly installationGlobalReset = false;
  readonly readFreshness: WorkshopTavernReadFreshness[] = [];
  checkWorldbookCache?: WorkshopTavernAdapter['checkWorldbookCache'];

  createReadScope(options?: Readonly<{ freshness?: WorkshopTavernReadFreshness }>) {
    this.readFreshness.push(options?.freshness ?? 'durable');
    return this;
  }

  close() {}

  prepareGlobalReset() {
    return Effect.fail(new Error('Global reset is unavailable in this fixture'));
  }

  applyGlobalReset() {
    return Effect.fail(new Error('Global reset is unavailable in this fixture'));
  }

  sessionIndex: string | number = 1;
  state: Omit<
    CapturedWorkshopTavernState,
    'worldbookNames' | 'ownershipWorldbooks' | 'worldbooks' | 'scriptIds'
  > & Readonly<{
    worldbooks: readonly (Omit<
      WorkshopTavernWorldbookProjection,
      'rawFingerprint' | 'unusableItems'
    > & Readonly<{
      rawFingerprint?: string;
      unusableItems?: WorkshopTavernWorldbookProjection['unusableItems'];
    }>)[];
  }> = {
    characterId: 'character-avatar.png',
    cardName: 'Character',
    bindings: { primary: null, additional: [] },
    worldbooks: [],
    regexes: [],
    externalRegexes: [],
    unusableItems: [],
    scriptTrees: [],
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [],
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      scriptExecution: null,
    },
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
      characterScripts: false,
      scriptExecution: false,
    },
  };

  readonly calls: string[] = [];
  readonly regexMutations: WorkshopTavernCharacterRegexMutation[] = [];
  failRebind = false;
  failGlobalRegex = false;
  failEnvironment = false;
  worldbookWritesSubmitted = false;
  /**
   * Replace Worldbooks as a host with `applyWorldbookWrites` does through the
   * owner bridge's preflight-aware writer (#1334). By default a replacement
   * reads and serializes the stored book again, as a precondition read; the
   * owner bridge does that only for older callers. This path trusts the apply
   * preflight's read instead: it parses the captured fingerprint once and
   * compares it with the stored book, as the native save compares its page
   * cache, so an edit since the preflight is still refused. The write is
   * reported as submitted, for the final capture to confirm.
   */
  preflightAwareWorldbookWrites = false;
  scanError: Error | null = null;
  scanCount = 0;
  beforeOwnershipScan: (() => void) | null = null;
  beforeRegexMutation: (() => void) | null = null;
  beforeWorldbookSwitch: (() => void) | null = null;
  beforeWorldbookReplacement: (() => void) | null = null;
  beforeRebind: (() => void) | null = null;

  getCurrentCharacterId(): WorkshopTavernAdapterEffect<string> {
    return fromAsync(async () => {
      return this.state.characterId;
    });
  }

  scanOwnership(): WorkshopTavernAdapterEffect<WorkshopTavernOwnershipScan> {
    return fromAsync(async () => {
      this.scanCount += 1;
      this.beforeOwnershipScan?.();
      if (this.scanError !== null) throw this.scanError;
      return cloneFixture({
        characterId: this.state.characterId,
        cardName: this.state.cardName,
        bindings: this.state.bindings,
        worldbookNames: this.state.worldbooks.map(({ name }) => name),
        ownershipWorldbooks: this.state.worldbooks.map((worldbook) => ({
          name: worldbook.name,
          controls: worldbook.entries.flatMap((candidate) => {
            const kind = candidate.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
              ? 'binding' as const
              : candidate.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME
                ? 'ledger' as const
                : null;
            return kind === null
              ? []
              : [{ kind, status: 'valid' as const, entry: candidate }];
          }),
        })),
      });
    });
  }

  /** A test of a host whose owner bridge deletes Workshop books turns `deleteWorldbook` on. */
  installationMaintenance: { characterLinks: false; detachWorldbookBinding: false; deleteWorldbook: boolean } = {
    characterLinks: false, detachWorldbookBinding: false, deleteWorldbook: false,
  };
  /** A host that accepts a deletion but keeps the book. */
  keepsDeletedWorldbooks = false;

  /** Every fixture book is a Workshop book; maintenance reads them like the ownership scan. */
  scanInstallations() {
    return fromAsync(async () => {
      const scan = await runPromise(this.scanOwnership());
      return {
        characterId: scan.characterId,
        cardName: scan.cardName,
        bindings: scan.bindings,
        workshopWorldbookNames: scan.worldbookNames,
        books: scan.ownershipWorldbooks.map((book) => ({ ...book, status: 'read' as const })),
        omittedBookCount: 0,
      };
    });
  }

  describeCharacterLinks(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('Fixture character links are unavailable');
    });
  }

  detachWorldbookBinding(): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      throw new Error('Fixture cannot detach Worldbooks');
    });
  }

  deleteWorldbook(name: string, expected: WorkshopTavernWorldbookProjection): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      if (!this.installationMaintenance.deleteWorldbook) throw new Error('Fixture cannot delete Worldbooks');
      this.calls.push(`worldbook-delete:${name}`);
      const current = this.state.worldbooks.filter((candidate) => candidate.name === name);
      if (expected.name !== name || current.length !== 1 || !matchesCapturedFingerprint(current[0]!, expected)) {
        throw new WorkshopTavernMutationConflictError();
      }
      if (this.keepsDeletedWorldbooks) return;
      this.state = { ...this.state, worldbooks: this.state.worldbooks.filter((worldbook) => worldbook.name !== name) };
    });
  }

  readWorldbook(
    name: string,
    options?: Parameters<WorkshopTavernAdapter['readWorldbook']>[1],
  ): WorkshopTavernAdapterEffect<WorkshopTavernWorldbookProjection> {
    return fromAsync(async () => {
      const worldbook = this.state.worldbooks.find(
        (candidate) => candidate.name === name,
      );
      if (!worldbook) throw new Error('Fixture Worldbook is unavailable');
      return cloneFixture({
        name,
        // A fingerprint read projects no content, as the adapter's does.
        entries: options?.fingerprintOnly ? [] : worldbook.entries,
        unusableItems: options?.fingerprintOnly ? [] : worldbook.unusableItems ?? [],
        ...(!options?.observationOnly && { rawFingerprint: worldbook.rawFingerprint ?? JSON.stringify(worldbook.entries) }),
      });
    });
  }

  captureCharacterRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernCharacterRegexCapture> {
    return fromAsync(async () => {
      const regexes = cloneFixture(this.state.regexes);
      const byId = new Map<string, { regex: WorkshopTavernObservedRegexV1; raw: WorkshopTavernObservedRegexV1 } | null>();
      for (const regex of regexes) byId.set(regex.id, byId.has(regex.id) ? null : { regex, raw: regex });
      return {
        byId,
        target: {
          sessionIndex: this.sessionIndex,
          avatar: this.state.characterId,
        },
        rawRegexes: cloneFixture(this.state.regexes),
        regexes,
        unusableItems: this.unusableRegexes('characterRegexes'),
      };
    });
  }

  /** The host's unusable Regex of one collection, as the adapter locates them. */
  unusableRegexes(scope: 'characterRegexes' | 'globalRegexes' | 'presetRegexes') {
    return cloneFixture(this.state.unusableItems.flatMap((item) => (
      item.scope === scope ? [{ position: item.position, id: item.id, name: item.name, enabled: item.enabled }] : []
    )));
  }

  readCharacterRegexes(): WorkshopTavernAdapterEffect<readonly WorkshopTavernObservedRegexV1[]> {
    return fromAsync(async () => {
      return (await runPromise(this.captureCharacterRegexes())).regexes;
    });
  }

  /**
   * The real owner bridge over a Tavern Helper host fixture. Without it this
   * adapter models a host that cannot read or install scripts.
   */
  scriptHost: WorkshopTavernAdapter | null = null;
  afterScriptMutation: (() => void) | null = null;

  captureCharacterScripts(options?: Readonly<{ compareActive?: boolean }>) {
    return this.scriptHost === null ? Effect.succeed(null) : this.scriptHost.captureCharacterScripts(options);
  }

  mutateCharacterScripts(
    mutation: WorkshopTavernCharacterScriptMutation,
  ): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      this.calls.push('scripts');
      if (this.scriptHost === null) throw new TypeError('Fixture host cannot write scripts');
      await runPromise(this.scriptHost.mutateCharacterScripts(mutation));
      this.afterScriptMutation?.();
    });
  }

  readGlobalRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernExternalRegexCollection> {
    return fromAsync(async () => {
      if (this.failGlobalRegex) throw new Error('fixture global Regex failure');
      return {
        locators: cloneFixture(this.state.externalRegexes.filter(({ scope }) => scope === 'global')),
        unusableItems: this.unusableRegexes('globalRegexes'),
      };
    });
  }

  readPresetRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernExternalRegexCollection> {
    return fromAsync(async () => {
      return {
        locators: cloneFixture(this.state.externalRegexes.filter(({ scope }) => scope === 'preset')),
        unusableItems: this.unusableRegexes('presetRegexes'),
      };
    });
  }

  readEnvironment() {
    return fromAsync(async () => {
      if (this.failEnvironment) throw new Error('fixture environment failure');
      const scriptExecution = this.scriptHost === null
        ? null
        : (await runPromise(this.scriptHost.readEnvironment())).environment.scriptExecution;
      return cloneFixture({
        environment: {
          ...this.state.environment,
          ...(this.scriptHost === null ? {} : { scriptExecution }),
        },
        coverage: {
          runtime: this.state.coverage.runtime,
          extensions: this.state.coverage.extensions,
          regexExecution: this.state.coverage.regexExecution,
          scriptExecution: this.scriptHost === null
            ? this.state.coverage.scriptExecution
            : scriptExecution !== null,
        },
      });
    });
  }

  /** Characters the controller re-rendered the chat for, apart from `calls`. */
  readonly chatReloads: string[] = [];
  reloadChatError: Error | null = null;

  reloadChat(characterId: string): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      this.chatReloads.push(characterId);
      if (this.reloadChatError !== null) throw this.reloadChatError;
    });
  }

  mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
  ): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      this.calls.push('regex');
      this.regexMutations.push(cloneFixture(mutation));
      this.beforeRegexMutation?.();
      if (
        !Object.is(this.sessionIndex, mutation.capture.target.sessionIndex)
        || this.state.characterId !== mutation.capture.target.avatar
        || !sameFixtureJson(this.state.regexes, mutation.capture.rawRegexes)
      ) {
        throw new WorkshopTavernMutationConflictError();
      }
      const removeIds = new Set(mutation.removals.map(({ expected }) => {
        const matches = this.state.regexes.filter((candidate) => (
          candidate.id === expected.id
        ));
        if (matches.length !== 1 || !sameFixtureJson(matches[0], expected)) {
          throw new WorkshopTavernMutationConflictError();
        }
        return expected.id;
      }));
      const regexes = this.state.regexes.filter((regex) => !removeIds.has(regex.id));
      for (const update of mutation.updates) {
        const expected = update.expected;
        const targetId = update.kind === 'enabled'
          ? update.expected.id
          : update.regex.id;
        const targetName = update.kind === 'enabled'
          ? update.expected.scriptName
          : update.regex.scriptName;
        const locator = expected ?? { id: targetId, scriptName: targetName };
        const matches = regexes.filter((candidate) => (
          candidate.id === locator.id
        ));
        if (
          (expected === null && matches.length !== 0)
          || (
            expected !== null
            && (matches.length !== 1 || !sameFixtureJson(matches[0], expected))
          )
        ) throw new WorkshopTavernMutationConflictError();
        const target = update.kind === 'enabled'
          ? {
            ...expected,
            enabled: update.enabled,
          }
          : update.regex;
        const index = regexes.findIndex((regex) => (
          regex.id === (expected?.id ?? target.id)
        ));
        if (index === -1) regexes.push(cloneFixture(target as WorkshopTavernObservedRegexV1));
        else regexes[index] = cloneFixture(target as WorkshopTavernObservedRegexV1);
      }
      const ordered = new Map(regexes.filter(({ id }) => (
        mutation.managedOrderIds.includes(id)
      )).map((regex) => [regex.id, regex]));
      let orderIndex = 0;
      this.state = {
        ...this.state,
        regexes: regexes.map((regex) => (
          mutation.managedOrderIds.includes(regex.id)
            ? ordered.get(mutation.managedOrderIds[orderIndex++]!)!
            : regex
        )),
      };
    });
  }

  /** Tests of a bridge released before in-place replacement turn it off. */
  rewritesWorldbookEntries = true;

  setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
    _expected?: WorkshopTavernWorldbookProjection,
  ): WorkshopTavernAdapterEffect<WorkshopTavernWriteResult> {
    return fromAsync(async () => {
      this.calls.push(`worldbook-switch:${name}`);
      if (!this.rewritesWorldbookEntries && changes.some(({ entry }) => entry !== undefined)) {
        throw new Error('This bridge cannot rewrite Worldbook entries');
      }
      this.beforeWorldbookSwitch?.();
      const worldbook = this.state.worldbooks.find((candidate) => candidate.name === name);
      if (!worldbook) throw new WorkshopTavernMutationConflictError();
      const byUid = new Map(changes.map((change) => [change.uid, change]));
      this.state = {
        ...this.state,
        worldbooks: this.state.worldbooks.map((candidate) => candidate.name === name
          ? {
            ...candidate,
            entries: candidate.entries.map((entry) => {
              const change = byUid.get(entry.uid);
              if (!change) return entry;
              if (entry.enabled !== change.expectedEnabled) throw new Error('stale fixture');
              // An in-place rewrite keeps the stored host metadata.
              return change.entry === undefined
                ? { ...entry, enabled: change.enabled }
                : { ...cloneFixture(change.entry), ...(entry.extra !== undefined && { extra: entry.extra }), enabled: change.enabled };
            }),
          }
          : candidate),
      };
      return this.worldbookWritesSubmitted ? 'submitted' : undefined;
    });
  }

  replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntry[],
  ): WorkshopTavernAdapterEffect<WorkshopTavernWriteResult> {
    return fromAsync(async () => {
      this.calls.push(`worldbook:${name}`);
      this.beforeWorldbookReplacement?.();
      const current = this.state.worldbooks.filter((candidate) => (
        candidate.name === name
      ));
      if (
        current.length > 1
        || (expected === null && current.length !== 0)
        || (
          expected !== null
          && (
            current.length !== 1
            || !(this.preflightAwareWorldbookWrites
              ? matchesCapturedFingerprint(current[0]!, expected)
              : sameFixtureJson(await runPromise(this.readWorldbook(name)), expected))
          )
        )
      ) throw new WorkshopTavernMutationConflictError();
      this.state = {
        ...this.state,
        worldbooks: [
          ...this.state.worldbooks.filter((worldbook) => worldbook.name !== name),
          { name, entries: cloneFixture([...entries]) },
        ],
      };
      return this.worldbookWritesSubmitted || this.preflightAwareWorldbookWrites ? 'submitted' : undefined;
    });
  }

  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
  ): WorkshopTavernAdapterEffect<void> {
    return fromAsync(async () => {
      this.beforeRebind?.();
      if (this.state.characterId !== expectedCharacterId) {
        throw new WorkshopTavernMutationConflictError();
      }
      if (!sameFixtureJson(this.state.bindings, expectedBindings)) {
        throw new WorkshopTavernMutationConflictError();
      }
      this.calls.push('rebind');
      if (this.failRebind) throw new Error('fixture rebind failure');
      this.state = { ...this.state, bindings: cloneFixture(targetBindings) };
    });
  }
}
