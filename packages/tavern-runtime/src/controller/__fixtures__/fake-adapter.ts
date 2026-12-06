import { type WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernOwnershipScan,
  WorkshopTavernReadFreshness,
  WorkshopTavernRegexCollection,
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


export function sameFixtureJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export class FakeAdapter implements WorkshopTavernAdapter {
  readonly readFreshness: WorkshopTavernReadFreshness[] = [];
  checkWorldbookCache?: WorkshopTavernAdapter['checkWorldbookCache'];

  createReadScope(options?: Readonly<{ freshness?: WorkshopTavernReadFreshness }>) {
    this.readFreshness.push(options?.freshness ?? 'durable');
    return this;
  }

  close() {}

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
  scanError: Error | null = null;
  scanCount = 0;
  beforeOwnershipScan: (() => void) | null = null;
  beforeRegexMutation: (() => void) | null = null;
  beforeWorldbookSwitch: (() => void) | null = null;
  beforeWorldbookReplacement: (() => void) | null = null;
  beforeRebind: (() => void) | null = null;

  async getCurrentCharacterId(): Promise<string> {
    return this.state.characterId;
  }

  async scanOwnership(): Promise<WorkshopTavernOwnershipScan> {
    this.scanCount += 1;
    this.beforeOwnershipScan?.();
    if (this.scanError !== null) throw this.scanError;
    return structuredClone({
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
  }

  readonly installationMaintenance = { characterLinks: false, detachWorldbookBinding: false, deleteWorldbook: false } as const;

  /** Every fixture book is a Workshop book; maintenance reads them like the ownership scan. */
  async scanInstallations() {
    const scan = await this.scanOwnership();
    return {
      characterId: scan.characterId,
      cardName: scan.cardName,
      bindings: scan.bindings,
      workshopWorldbookNames: scan.worldbookNames,
      books: scan.ownershipWorldbooks.map((book) => ({ ...book, status: 'read' as const })),
      omittedBookCount: 0,
    };
  }

  async describeCharacterLinks(): Promise<never> {
    throw new Error('Fixture character links are unavailable');
  }

  async detachWorldbookBinding(): Promise<void> {
    throw new Error('Fixture cannot detach Worldbooks');
  }

  async deleteWorldbook(): Promise<void> {
    throw new Error('Fixture cannot delete Worldbooks');
  }

  async readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection> {
    const worldbook = this.state.worldbooks.find(
      (candidate) => candidate.name === name,
    );
    if (!worldbook) throw new Error('Fixture Worldbook is unavailable');
    return structuredClone({
      ...worldbook,
      unusableItems: worldbook.unusableItems ?? [],
      rawFingerprint: worldbook.rawFingerprint
        ?? JSON.stringify(worldbook.entries),
    });
  }

  async captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture> {
    const regexes = structuredClone(this.state.regexes);
    return {
      target: {
        sessionIndex: this.sessionIndex,
        avatar: this.state.characterId,
      },
      rawRegexes: structuredClone(this.state.regexes),
      regexes,
      unusableItems: this.unusableRegexes('characterRegexes'),
    };
  }

  /** The host's unusable Regex of one collection, as the adapter locates them. */
  unusableRegexes(scope: 'characterRegexes' | 'globalRegexes' | 'presetRegexes') {
    return structuredClone(this.state.unusableItems.flatMap((item) => (
      item.scope === scope ? [{ position: item.position, id: item.id, name: item.name, enabled: item.enabled }] : []
    )));
  }

  async readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
    return (await this.captureCharacterRegexes()).regexes;
  }

  /**
   * The real owner bridge over a Tavern Helper host fixture. Without it this
   * adapter models a host that cannot read or install scripts.
   */
  scriptHost: WorkshopTavernAdapter | null = null;
  afterScriptMutation: (() => void) | null = null;

  async captureCharacterScripts() {
    return this.scriptHost === null ? null : this.scriptHost.captureCharacterScripts();
  }

  async mutateCharacterScripts(
    mutation: WorkshopTavernCharacterScriptMutation,
  ): Promise<void> {
    this.calls.push('scripts');
    if (this.scriptHost === null) throw new TypeError('Fixture host cannot write scripts');
    await this.scriptHost.mutateCharacterScripts(mutation);
    this.afterScriptMutation?.();
  }

  async readGlobalRegexes(): Promise<WorkshopTavernRegexCollection> {
    if (this.failGlobalRegex) throw new Error('fixture global Regex failure');
    return {
      regexes: structuredClone(this.state.externalRegexes.flatMap(({ scope, regex }) => (scope === 'global' ? [regex] : []))),
      unusableItems: this.unusableRegexes('globalRegexes'),
    };
  }

  async readPresetRegexes(): Promise<WorkshopTavernRegexCollection> {
    return {
      regexes: structuredClone(this.state.externalRegexes.flatMap(({ scope, regex }) => (scope === 'preset' ? [regex] : []))),
      unusableItems: this.unusableRegexes('presetRegexes'),
    };
  }

  async readEnvironment() {
    if (this.failEnvironment) throw new Error('fixture environment failure');
    const scriptExecution = this.scriptHost === null
      ? null
      : (await this.scriptHost.readEnvironment()).environment.scriptExecution;
    return structuredClone({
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
  }

  async mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
  ): Promise<void> {
    this.calls.push('regex');
    this.regexMutations.push(structuredClone(mutation));
    this.beforeRegexMutation?.();
    if (
      !Object.is(this.sessionIndex, mutation.target.sessionIndex)
      || this.state.characterId !== mutation.target.avatar
      || !sameFixtureJson(this.state.regexes, mutation.expectedRawRegexes)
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
      if (index === -1) regexes.push(structuredClone(target as WorkshopTavernObservedRegexV1));
      else regexes[index] = structuredClone(target as WorkshopTavernObservedRegexV1);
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
  }

  async setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
    _expected?: WorkshopTavernWorldbookProjection,
  ): Promise<WorkshopTavernWriteResult> {
    this.calls.push(`worldbook-switch:${name}`);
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
            return { ...entry, enabled: change.enabled };
          }),
        }
        : candidate),
    };
    return this.worldbookWritesSubmitted ? 'submitted' : undefined;
  }

  async replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntry[],
  ): Promise<WorkshopTavernWriteResult> {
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
          || !sameFixtureJson(
            await this.readWorldbook(name),
            expected,
          )
        )
      )
    ) throw new WorkshopTavernMutationConflictError();
    this.state = {
      ...this.state,
      worldbooks: [
        ...this.state.worldbooks.filter((worldbook) => worldbook.name !== name),
        { name, entries: structuredClone([...entries]) },
      ],
    };
    return this.worldbookWritesSubmitted ? 'submitted' : undefined;
  }

  async rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
  ): Promise<void> {
    this.beforeRebind?.();
    if (this.state.characterId !== expectedCharacterId) {
      throw new WorkshopTavernMutationConflictError();
    }
    if (!sameFixtureJson(this.state.bindings, expectedBindings)) {
      throw new WorkshopTavernMutationConflictError();
    }
    this.calls.push('rebind');
    if (this.failRebind) throw new Error('fixture rebind failure');
    this.state = { ...this.state, bindings: structuredClone(targetBindings) };
  }
}
