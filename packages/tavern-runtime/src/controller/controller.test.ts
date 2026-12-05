import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { lowestWorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  decodeWorkshopTavernSnapshotBytes,
  projectWorkshopTavernRegexObservableV1,
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernApplyPlanSchemaV2,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageDataSchemaV7,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernCardRegexStateV1,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import {
  upgradeWorkshopCharacterPoolSupersededRegex,
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  WorkshopDymodVerificationError,
  WorkshopDymodCryptoError,
  type WorkshopDymodVerifiedReleaseEntry,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import {
  workshopTavernMarkerSourceVectorsV1,
  workshopTavernPreservedLedgerRegexVectorsV1,
  workshopTavernUnrecordedLedgerRegexVectorsV1,
} from '@daoyuan/rules/tavern-apply/vectors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  createSillyTavernWorkshopAdapter,
} from '../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernLedgerEntry,
  inspectWorkshopTavernComponentSelectionEntry,
  inspectWorkshopTavernEntryIdentity,
  workshopTavernInstallationLedgerCodec,
  type WorkshopTavernHostWorldbookEntry,
} from '../domain';
import { WorkshopTavernController } from './controller';
import {
  WorkshopTavernRuntimeEntitiesInvalidError,
  readWorkshopTavernRuntimeContent,
  projectWorkshopTavernRuntimeContent,
} from './inventory';
import { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';
import { createOwnerHost, type OwnerHost } from '../entrypoint/__fixtures__/owner-host';
import { persistedWorldbookEntry } from '../entrypoint/__fixtures__/worldbook-entry';
import type { HostFailureReport, HostFailureReporter } from '../host-operations/report';
import {
  createTavernHelperHostFixture,
  type TavernHelperHostFixtureOptions,
} from '../entrypoint/__fixtures__/tavern-helper-host';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const installationId = '123e4567-e89b-42d3-a456-426614174000';
const artifactSha256 = 'a'.repeat(64);
const releaseDocumentSha256 = 'b'.repeat(64);
const indexSha256 = 'c'.repeat(64);
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const imageUrl = 'https://images.example/portrait.webp';
const packageId = 'mod:publisher.example';
const upgradedArtifactSha256 = 'd'.repeat(64);
const upgradedReleaseDocumentSha256 = 'e'.repeat(64);
const registryValidFromEpochMilliseconds = 1_700_000_000_000;
const registryExpiresAtEpochMilliseconds = 4_102_444_800_000;
const uncontrolledRegexId = '123e4567-e89b-42d3-a456-426614174001';
const managedRegexIds = [
  '123e4567-e89b-42d3-a456-426614174020',
  '123e4567-e89b-42d3-a456-426614174021',
] as const;
const remappedRegexId = '123e4567-e89b-42d3-a456-426614174099';
const managedRegexEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ac1',
] as const;
const capturedSnapshots = new Map<
  string,
  ReturnType<typeof decodeWorkshopTavernSnapshotBytes>
>();

function planRelease(
  release: WorkshopTavernReleaseIdentityV1,
): WorkshopTavernPlanReleaseV1 {
  return {
    packageId: release.packageId,
    version: release.version,
    artifactSha256: release.artifact.sha256,
    releaseDocumentSha256: release.releaseDocumentSha256,
  };
}

function registrySnapshotTransfer(): WorkshopTavernRegistrySnapshotTransferV1 {
  return {
    descriptorBytes: new Uint8Array([1, 2, 3]),
    indexBytes: new Uint8Array([4, 5, 6]),
  };
}

function builtinRegex(
  index: number,
  replaceString: string,
  enabled = true,
): WorkshopTavernObservedRegexV1 {
  return {
    id: `123e4567-e89b-42d3-a456-42661417401${index}`,
    scriptName: `Built-in random pool ${index}`,
    enabled,
    findRegex: `/\\[RANDOM_${index}\\]/gu`,
    replaceString,
    trimStrings: [],
    source: {
      userInput: true,
      aiOutput: true,
      slashCommand: false,
      worldInfo: true,
      reasoning: false,
    },
    destination: { display: true, prompt: true },
    runOnEdit: false,
    substituteRegex: index === 0 ? 0 : 2,
    minDepth: null,
    maxDepth: null,
  };
}

/** A stored global Regex the read model cannot represent, as a capture accounts for it. */
function unreadableGlobalRegex(id: string): CapturedWorkshopTavernState['unusableItems'][number] {
  return { scope: 'globalRegexes', position: 1, id, name: 'Unreadable', enabled: true };
}

function regexContent(regex: WorkshopTavernObservedRegexV1) {
  const observable = projectWorkshopTavernRegexObservableV1(regex);
  if (observable.kind !== 'regex') throw new TypeError('Expected Regex content');
  return observable.content;
}

function clone<Value>(value: Value): Value {
  return structuredClone(value);
}

function deferred<Value = void>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function sameFixtureJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function entry(
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    enabled = true,
  }: Readonly<{
    version?: string;
    sha256?: string;
    enabled?: boolean;
  }> = {},
): Omit<WorkshopTavernHostWorldbookEntry, 'uid'> {
  return {
    name: `[MOD][Example][${version}][${packageId}#${sha256.slice(0, 16)}]`
      + `[${entryId}]`,
    enabled,
    strategy: {
      type: 'constant',
      keys: [],
      keysSecondary: { logic: 'and_any', keys: [] },
      scanDepth: 'same_as_global',
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 4,
      order: 100,
    },
    content: 'managed content',
    probability: 100,
    recursion: {
      preventIncoming: false,
      preventOutgoing: false,
      delayUntil: null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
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

function signedWorldbook(content = 'managed content') {
  return {
    id: 1,
    keys: [],
    secondary_keys: [],
    comment: 'Example',
    content,
    constant: true,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'after_char' as const,
    use_regex: true as const,
    extensions: {
      position: 4,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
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

function signedRegex(index: 0 | 1, version: string) {
  return {
    id: managedRegexIds[index],
    scriptName: `Managed Regex ${index}`,
    disabled: false,
    runOnEdit: false,
    findRegex: `/\\[RANDOM_${index}\\]/gu`,
    trimStrings: [],
    replaceString: `managed-${version}-${index}`,
    placement: [1 as const, 2 as const, 5 as const],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: true,
  };
}

function managedRegexMarker(
  index: 0 | 1,
  version = '1.0.0',
  sha256 = artifactSha256,
): string {
  return `[MOD][Example][${version}]`
    + `[${packageId}#${sha256.slice(0, 16)}]`
    + `[${managedRegexEntryIds[index]}]`;
}

function adoptableRegex(): WorkshopTavernObservedRegexV1 {
  return {
    ...builtinRegex(0, 'managed-1.0.0-0'),
    id: uncontrolledRegexId,
    scriptName: managedRegexMarker(0),
  };
}

function signedEntryKey(
  release: WorkshopTavernPlanReleaseV1,
  releaseEntryId: string,
): string {
  return `${release.packageId}\u0000${release.version}\u0000`
    + `${release.artifactSha256}\u0000${release.releaseDocumentSha256}\u0000`
    + releaseEntryId;
}

const signedEntryFixtures = new Map<string, WorkshopDymodVerifiedReleaseEntry>();

function registerSignedEntry(
  release: WorkshopTavernPlanReleaseV1,
  releaseEntryId: string,
  fixture: WorkshopDymodVerifiedReleaseEntry,
): void {
  signedEntryFixtures.set(signedEntryKey(release, releaseEntryId), fixture);
}

function verifiedTransportFor(
  selectedPlan: WorkshopTavernApplyPlanV2,
  artifacts: readonly WorkshopTavernArtifactTransferV1[],
): WorkshopDymodVerifiedTransport {
  const releases: readonly WorkshopDymodVerifiedRegistryRelease[] =
    selectedPlan.evidence.map((release) => clone(release));
  const releaseByKey = new Map(releases.map((release) => [
    `${release.packageId}\u0000${release.version}`,
    release,
  ]));
  const materials = artifacts.map((artifact) => {
    const selected = [
      ...selectedPlan.target.packages,
      ...selectedPlan.source.packages,
    ].find(({ release }) => (
      release.packageId === artifact.release.packageId
      && release.version === artifact.release.version
      && release.artifactSha256 === artifact.release.artifact.sha256
      && release.releaseDocumentSha256
        === artifact.release.releaseDocumentSha256
    ));
    if (!selected) throw new TypeError('Fixture artifact is not selected');
    const verifiedRelease = releaseByKey.get(
      `${selected.release.packageId}\u0000${selected.release.version}`,
    );
    if (!verifiedRelease) {
      throw new TypeError('Fixture verified release is unavailable');
    }
    return {
      release: verifiedRelease,
      package: {
        type: 'mod' as const,
        id: selected.release.packageId,
        name: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
        version: selected.release.version,
        displayName: 'Example',
        publisherId: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      entries: selected.entries.map((inventory) => {
        const fixture = signedEntryFixtures.get(signedEntryKey(
          selected.release,
          inventory.entryId,
        ));
        if (!fixture || fixture.kind !== inventory.kind) {
          throw new TypeError('Signed entry fixture is unavailable');
        }
        return fixture;
      }),
    };
  });
  return {
    registry: {
      identity: { ...selectedPlan.registry },
      validFromEpochMilliseconds: registryValidFromEpochMilliseconds,
      expiresAtEpochMilliseconds: registryExpiresAtEpochMilliseconds,
      releases,
    },
    materials,
  };
}

class FakeAdapter implements WorkshopTavernAdapter {
  readonly readFreshness: WorkshopTavernReadFreshness[] = [];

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
  scanError: unknown = null;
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
    return clone({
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
    return clone({
      ...worldbook,
      unusableItems: worldbook.unusableItems ?? [],
      rawFingerprint: worldbook.rawFingerprint
        ?? JSON.stringify(worldbook.entries),
    });
  }

  async captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture> {
    const regexes = clone(this.state.regexes);
    return {
      target: {
        sessionIndex: this.sessionIndex,
        avatar: this.state.characterId,
      },
      rawRegexes: clone(this.state.regexes),
      regexes,
      unusableItems: this.unusableRegexes('characterRegexes'),
    };
  }

  /** The host's unusable Regex of one collection, as the adapter locates them. */
  unusableRegexes(scope: 'characterRegexes' | 'globalRegexes' | 'presetRegexes') {
    return clone(this.state.unusableItems.flatMap((item) => (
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
      regexes: clone(this.state.externalRegexes.flatMap(({ scope, regex }) => (scope === 'global' ? [regex] : []))),
      unusableItems: this.unusableRegexes('globalRegexes'),
    };
  }

  async readPresetRegexes(): Promise<WorkshopTavernRegexCollection> {
    return {
      regexes: clone(this.state.externalRegexes.flatMap(({ scope, regex }) => (scope === 'preset' ? [regex] : []))),
      unusableItems: this.unusableRegexes('presetRegexes'),
    };
  }

  async readEnvironment() {
    if (this.failEnvironment) throw new Error('fixture environment failure');
    const scriptExecution = this.scriptHost === null
      ? null
      : (await this.scriptHost.readEnvironment()).environment.scriptExecution;
    return clone({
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
    this.regexMutations.push(clone(mutation));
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
      if (index === -1) regexes.push(clone(target as WorkshopTavernObservedRegexV1));
      else regexes[index] = clone(target as WorkshopTavernObservedRegexV1);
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
        { name, entries: clone([...entries]) },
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
    this.state = { ...this.state, bindings: clone(targetBindings) };
  }
}

type ControllerOptions = ConstructorParameters<typeof WorkshopTavernController>[0];
type AppliedRuntimeState = Parameters<NonNullable<ControllerOptions['onApplySucceeded']>>[0];

/**
 * Every failure report a harness controller delivered, in order. The harness
 * injects this sink in place of the console-and-Sentry reporter; reset per test.
 */
const failureReports: HostFailureReport[] = [];
const recordFailure: HostFailureReporter = (report) => { failureReports.push(report); };

/** The operations of the failures harness controllers reported, in order. */
function reportedOperations(): string[] {
  return failureReports.map(({ operation }) => operation);
}

/**
 * Issues the planned Regex IDs in order, then fresh IDs no fixture names, so
 * an unexpected new identity shows up in the stored Regex and the Ledger.
 */
function regexIdSource(...planned: string[]): () => string {
  let unplanned = 0;
  return () => planned.shift() ?? `123e4567-e89b-42d3-a456-${String(++unplanned).padStart(12, '0')}`;
}

function createHarness(
  adapter = new FakeAdapter(),
  options: Readonly<{
    now?: () => number;
    createRegexId?: () => string;
    createScriptId?: () => string;
  }> = {},
) {
  let nextId = 0;
  const verify = vi.fn(async (input: Readonly<{
    plan: WorkshopTavernApplyPlanV2;
    registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
    artifacts: readonly WorkshopTavernArtifactTransferV1[];
  }>): Promise<WorkshopDymodVerifiedTransport> => (
    verifiedTransportFor(input.plan, input.artifacts)
  ));
  /** The verified states handed to the runtime refresh, in order. */
  const runtimeRefreshes: AppliedRuntimeState[] = [];
  const harness = {
    adapter,
    emitted: [] as WorkshopTavernHostMessage[],
    verify,
    runtimeRefreshes,
    /** The runtime refresh the next verified apply starts; replace to fail or hold it. */
    refreshRuntime: async (_state: AppliedRuntimeState): Promise<void> => undefined,
    controller: null as unknown as WorkshopTavernController,
    send: async (message: WorkshopTavernFrameMessage) => {
      await harness.controller.handle(message, (event) => harness.emitted.push(event));
    },
  };
  harness.controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++nextId).padStart(8, '0')}`,
    createInstallationId: () => installationId,
    createRegexId: options.createRegexId,
    createScriptId: options.createScriptId,
    now: options.now,
    onApplySucceeded: async (state) => {
      runtimeRefreshes.push(state);
      await harness.refreshRuntime(state);
    },
    reporter: recordFailure,
  });
  return harness;
}

function frameBase() {
  return {
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
  } as const;
}

function capturedSnapshot(snapshotId: string) {
  const snapshot = capturedSnapshots.get(snapshotId);
  if (snapshot === undefined) {
    throw new TypeError('Expected captured snapshot fixture');
  }
  return snapshot;
}

function capturedComponentSelection(
  snapshot: ReturnType<typeof decodeWorkshopTavernSnapshotBytes>,
) {
  const selection = snapshot.componentSelection;
  return selection === null
    ? null
    : {
        coreVersion: selection.coreVersion,
        cardManifestHash: selection.cardManifestHash,
        selectedComponentIds: [...selection.selectedComponentIds],
      };
}

type CurrentPlanInput = Readonly<{
  source: Readonly<{ packages: readonly Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>[] }>;
  target: Readonly<{ packages: readonly Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>[] }>;
}>;

/**
 * Fixture plans that name no entry-content version read at the lowest
 * version their kinds need, as a canonical writer tags them.
 */
function currentPlan(input: object): WorkshopTavernApplyPlanV2 {
  const plan = input as CurrentPlanInput;
  const tag = <Package extends Readonly<{ entries: readonly Readonly<{ kind: WorkshopEntryKind }>[] }>>(pkg: Package) => (
    'contentVersion' in pkg
      ? pkg
      : { ...pkg, contentVersion: lowestWorkshopEntryContentVersion(pkg.entries.map(({ kind }) => ({ type: kind }))) }
  );
  return workshopTavernApplyPlanSchemaV2.parse({
    ...plan,
    source: { ...plan.source, packages: plan.source.packages.map(tag) },
    target: { ...plan.target, packages: plan.target.packages.map(tag) },
  });
}

function capturedSourcePackages(
  snapshot: ReturnType<typeof decodeWorkshopTavernSnapshotBytes>,
) {
  return snapshot.installation?.packages.flatMap((pkg) => {
    const entries = pkg.entries.flatMap((inventory) => {
      const enabled = inventory.kind === 'regex'
        ? snapshot.regexes.find(({ managed }) => (
            managed?.packageId === pkg.packageId
            && managed.entryId === inventory.entryId
          ))?.regex.enabled
        : inventory.kind === 'script'
          ? snapshot.scripts.find(({ managed }) => (
              managed?.packageId === pkg.packageId
              && managed.entryId === inventory.entryId
            ))?.script.enabled
          : snapshot.worldbookEntries.find(({ managed }) => (
              managed?.packageId === pkg.packageId
              && managed.entryId === inventory.entryId
            ))?.entry.enabled;
      return enabled === undefined ? [] : [{
        entryId: inventory.entryId,
        kind: inventory.kind,
        enabled,
      }];
    });
    return entries.length === 0 ? [] : [{
      release: {
        packageId: pkg.packageId,
        version: pkg.version,
        artifactSha256: pkg.artifactSha256,
        releaseDocumentSha256: pkg.releaseDocumentSha256,
      },
      entries,
    }];
  }) ?? [];
}

function plan(
  snapshotId: string,
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    enabled = true,
    installed = true,
    installationOwnership = 'manual',
    bodyMode = 'restore-signed',
    entryKind = 'worldbook',
    entryIds = [entryId],
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    enabled?: boolean;
    installed?: boolean;
    installationOwnership?: 'manual' | 'automatic';
    bodyMode?: 'preserve-current' | 'restore-signed';
    entryKind?: 'worldbook' | 'character';
    entryIds?: readonly string[];
  }> = {},
): WorkshopTavernApplyPlanV2 {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease: WorkshopTavernReleaseIdentityV1 = {
    packageId,
    version,
    artifact: {
      sha256,
      byteLength: 4,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    releaseDocumentSha256: documentSha256,
  };
  const sourceSelection = capturedComponentSelection(snapshot);
  const selectedPlan = currentPlan({
    kind: 'source-target',
    snapshotId,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    evidence: installed && bodyMode === 'restore-signed'
      ? [selectedRelease]
      : [],
    source: {
      componentSelection: sourceSelection,
      packages: capturedSourcePackages(snapshot),
      cardRegexes: [],
      primaryWorldbooks: [],
    },
    target: {
      componentSelection: sourceSelection ?? {
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'c'.repeat(64)}`,
        selectedComponentIds: [],
      },
      packages: installed
        ? [{
            release: planRelease(selectedRelease),
            installationOwnership,
            entries: entryIds.map((entryId) => ({
              entryId,
              kind: entryKind,
              enabled,
              body: { mode: bodyMode },
            })),
          }]
        : [],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
  if (!installed) return selectedPlan;
  for (const entryId of entryIds) {
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: entryKind,
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: signedWorldbook(),
      },
    });
  }
  return selectedPlan;
}

function managedRegexPlan(
  snapshotId: string,
  order: readonly (0 | 1)[],
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    bodyMode = 'restore-signed',
    enabled = true,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    bodyMode?: 'preserve-current' | 'restore-signed';
    enabled?: boolean;
  }> = {},
): WorkshopTavernApplyPlanV2 {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease: WorkshopTavernReleaseIdentityV1 = {
    packageId,
    version,
    artifact: {
      sha256,
      byteLength: 4,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    releaseDocumentSha256: documentSha256,
  };
  const sourceSelection = capturedComponentSelection(snapshot);
  const capturedPackages = capturedSourcePackages(snapshot);
  const capturedEntryIds = new Set(capturedPackages
    .filter(({ release }) => (
      release.packageId === packageId
      && release.version === version
      && release.artifactSha256 === sha256
      && release.releaseDocumentSha256 === documentSha256
    ))
    .flatMap(({ entries }) => entries.map(({ entryId }) => entryId)));
  const markerOrder = order.filter((index) => (
    !capturedEntryIds.has(managedRegexEntryIds[index])
  ));
  const markerSource = markerOrder.length > 0
    && markerOrder.every((index) => snapshot.regexes.some(({ regex }) => (
      regex.scriptName === managedRegexMarker(index, version, sha256)
    )))
      ? {
          release: planRelease(selectedRelease),
          entries: markerOrder.map((index) => ({
            entryId: managedRegexEntryIds[index],
            kind: 'regex' as const,
            enabled: snapshot.regexes.find(({ regex }) => (
              regex.scriptName === managedRegexMarker(index, version, sha256)
            ))!.regex.enabled,
          })),
        }
      : null;
  const selectedPlan = currentPlan({
    kind: 'source-target',
    snapshotId,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    evidence: bodyMode === 'restore-signed' || markerSource !== null
      ? [selectedRelease]
      : [],
    source: {
      componentSelection: sourceSelection,
      packages: markerSource === null
        ? capturedPackages
        : [...capturedPackages, markerSource],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
    target: {
      componentSelection: sourceSelection ?? {
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'c'.repeat(64)}`,
        selectedComponentIds: [],
      },
      packages: [{
        release: planRelease(selectedRelease),
        installationOwnership: 'manual',
        entries: order.map((index) => ({
          entryId: managedRegexEntryIds[index],
          kind: 'regex' as const,
          enabled,
          body: { mode: bodyMode },
        })),
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
  for (const index of order) {
    registerSignedEntry(
      selectedPlan.target.packages[0]!.release,
      managedRegexEntryIds[index],
      {
        entryId: managedRegexEntryIds[index],
        kind: 'regex',
        defaultEnabled: true,
        content: signedRegex(index, version),
      },
    );
  }
  return selectedPlan;
}

function artifactTransfer(
  selectedPlan: WorkshopTavernApplyPlanV2,
): WorkshopTavernArtifactTransferV1 {
  const release = selectedPlan.evidence[0];
  if (release === undefined) throw new TypeError('Expected plan evidence');
  return {
    release: clone(release),
    releaseDocumentBytes: new Uint8Array([1, 2, 3]),
    artifactBytes: new Uint8Array([4, 5, 6, 7]),
  };
}

function characterPlan(
  snapshotId: string,
  displayName = '林雪',
  bodyMode: 'preserve-current' | 'restore-signed' = 'restore-signed',
): WorkshopTavernApplyPlanV2 {
  const selectedPlan = plan(snapshotId, {
    entryKind: 'character',
    bodyMode,
  });
  registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
    entryId,
    kind: 'character',
    defaultEnabled: true,
    content: {
      displayName,
      images: [{ url: imageUrl, theme: 'default', tags: [] }],
      worldbook: signedWorldbook(),
    },
  });
  return selectedPlan;
}

/** Makes the fixture report skips like the adapter and records who may skip. */
function reportSkippedEntries(adapter: FakeAdapter, count = 1) {
  const allowed = new Map<string, boolean>();
  adapter.state = {
    ...adapter.state,
    bindings: { ...adapter.state.bindings, primary: 'User Primary' },
    worldbooks: [...adapter.state.worldbooks, { name: 'User Primary', entries: [] }],
  };
  const read = adapter.readWorldbook.bind(adapter);
  adapter.readWorldbook = async (
    name: string,
    options?: Readonly<{ skipUnusableEntries?: boolean }>,
  ) => {
    allowed.set(name, options?.skipUnusableEntries === true);
    return {
      ...await read(name),
      ...(options?.skipUnusableEntries === true
        ? { unusableItems: Array.from({ length: count }, (_, uid) => ({
            position: uid + 1, id: uid, name: `Third-party ${uid}`, enabled: true,
          })) }
        : {}),
    };
  };
  return allowed;
}

async function capture(harness: ReturnType<typeof createHarness>) {
  await harness.send({
    ...frameBase(),
    type: 'capture-snapshot',
    actionId: 'action_capture_0001',
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'snapshot') {
    const detail = event?.type === 'failure'
      ? `${event.code}/${event.diagnostic?.stage}/${event.diagnostic?.field}`
      : event?.type ?? 'none';
    throw new TypeError(`Expected snapshot, received ${detail}`);
  }
  const snapshot = decodeWorkshopTavernSnapshotBytes(event.snapshotBytes);
  capturedSnapshots.set(snapshot.snapshotId, snapshot);
  return snapshot;
}

type BuiltinRegexImplementation = Readonly<{
  sourceComponentId: WorkshopTavernCardRegexStateV1['componentId'];
  targetComponentId: WorkshopTavernCardRegexStateV1['componentId'];
}>;
type CardRegexTransition = Readonly<{
  source: WorkshopTavernCardRegexStateV1;
  target: WorkshopTavernCardRegexStateV1;
}>;

function implementationChanges(
  snapshot: Awaited<ReturnType<typeof capture>>,
  regexes: readonly WorkshopTavernObservedRegexV1[],
  options: Readonly<{
    sourceComponentId: BuiltinRegexImplementation['sourceComponentId'];
    targetComponentId: BuiltinRegexImplementation['targetComponentId'];
    targetPrefix: string;
  }>,
): readonly CardRegexTransition[] {
  return regexes.map((regex, index) => ({
    source: {
      sourceId: snapshot.regexes.find(
        ({ regex: candidate }) => candidate.id === regex.id,
      )!.sourceId,
      entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
        .members[index].sourceEntryId,
      componentId: options.sourceComponentId,
      sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
      enabled: regex.enabled,
      content: regexContent(regex),
    },
    target: {
      sourceId: snapshot.regexes.find(
        ({ regex: candidate }) => candidate.id === regex.id,
      )!.sourceId,
      entryId: options.targetComponentId
        === WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy
        ? WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].sourceEntryId
        : WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].generatedEntryId,
      componentId: options.targetComponentId,
      sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
      enabled: regex.enabled,
      content: regexContent({
        ...regex,
        replaceString: `${options.targetPrefix}-${index}`,
      }),
    },
  }));
}

function ordinaryRegexChange(
  snapshot: Awaited<ReturnType<typeof capture>>,
  regex: WorkshopTavernObservedRegexV1,
  enabled: boolean,
): CardRegexTransition {
  const source = snapshot.regexes.find(
    ({ regex: candidate }) => candidate.id === regex.id,
  );
  if (!source) throw new TypeError('Expected captured Regex source');
  return {
    source: {
      sourceId: source.sourceId,
      entryId: 'daoyuan.regex.ordinary_fixture',
      componentId: null,
      sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
      enabled: regex.enabled,
      content: regexContent(regex),
    },
    target: {
      sourceId: source.sourceId,
      entryId: 'daoyuan.regex.ordinary_fixture',
      componentId: null,
      sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
      enabled,
      content: regexContent(regex),
    },
  };
}

function withCardRegexes(
  selectedPlan: WorkshopTavernApplyPlanV2,
  changes: readonly CardRegexTransition[],
): WorkshopTavernApplyPlanV2 {
  return currentPlan({
    ...selectedPlan,
    source: {
      ...selectedPlan.source,
      cardRegexes: changes.map(({ source }) => source),
    },
    target: {
      ...selectedPlan.target,
      cardRegexes: changes.map(({ target }) => target),
    },
  });
}

function withPrimarySwitches(
  selectedPlan: WorkshopTavernApplyPlanV2,
  switches: readonly Readonly<{ sourceId: string; enabled: boolean }>[],
): WorkshopTavernApplyPlanV2 {
  const snapshot = capturedSnapshot(selectedPlan.snapshotId);
  const sourceStates = switches.map(({ sourceId }) => {
    const source = snapshot.worldbookEntries.find(
      (entry) => entry.sourceId === sourceId,
    );
    if (source?.source !== 'primary') {
      throw new TypeError('Expected primary Worldbook source fixture');
    }
    return { sourceId, enabled: source.entry.enabled };
  });
  return currentPlan({
    ...selectedPlan,
    source: {
      ...selectedPlan.source,
      primaryWorldbooks: sourceStates,
    },
    target: {
      ...selectedPlan.target,
      primaryWorldbooks: switches,
    },
  });
}

function removalPlan(
  snapshotId: string,
  removePackageIds: readonly string[],
  registry: WorkshopTavernApplyPlanV2['registry'] = {
    trustDomain: 'preview',
    generation: '1',
    indexSha256,
  },
): WorkshopTavernApplyPlanV2 {
  const snapshot = capturedSnapshot(snapshotId);
  const sourcePackages = capturedSourcePackages(snapshot);
  const ownershipByPackageId = new Map(
    snapshot.installation?.packages.map((pkg) => (
      [pkg.packageId, pkg.installationOwnership] as const
    )) ?? [],
  );
  const removals = new Set(removePackageIds);
  const sourceSelection = capturedComponentSelection(snapshot);
  return currentPlan({
    kind: 'source-target',
    snapshotId,
    registry,
    evidence: [],
    source: {
      componentSelection: sourceSelection,
      packages: sourcePackages,
      cardRegexes: [],
      primaryWorldbooks: [],
    },
    target: {
      componentSelection: sourceSelection,
      packages: sourcePackages
        .filter(({ release }) => !removals.has(release.packageId))
        .map((pkg) => ({
          release: pkg.release,
          installationOwnership:
            ownershipByPackageId.get(pkg.release.packageId) ?? 'manual',
          entries: pkg.entries.map((entry) => ({
            ...entry,
            body: { mode: 'preserve-current' as const },
          })),
        })),
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
}

async function prepare(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlanV2,
  artifacts: readonly WorkshopTavernArtifactTransferV1[] =
    selectedPlan.evidence.length === 0
      ? []
      : selectedPlan.evidence.map((release) => ({
          release: clone(release),
          releaseDocumentBytes: new Uint8Array([1, 2, 3]),
          artifactBytes: new Uint8Array([4, 5, 6, 7]),
        })),
) {
  await harness.send({
    ...frameBase(),
    type: 'prepare-apply',
    actionId: 'action_prepare_0001',
    plan: selectedPlan,
    registrySnapshot: registrySnapshotTransfer(),
    artifacts: [...artifacts],
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'prepared') {
    const detail = event?.type === 'failure'
      ? `${event.code}/${event.diagnostic?.stage}/${event.diagnostic?.field}`
      : event?.type ?? 'none';
    throw new TypeError(`Expected prepared, received ${detail}`);
  }
  return event;
}

async function prepareApply(adapter = new FakeAdapter()) {
  const harness = createHarness(adapter);
  const snapshot = await capture(harness);
  const prepared = await prepare(harness, plan(snapshot.snapshotId));
  const applyMessage = (actionId: string) => ({
    ...frameBase(),
    type: 'apply-prepared',
    actionId,
    previewId: prepared.previewId,
  }) as const;
  return { adapter, harness, snapshot, applyMessage };
}

async function apply(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlanV2,
  actionId: string,
  artifacts?: readonly WorkshopTavernArtifactTransferV1[],
) {
  const prepared = await prepare(harness, selectedPlan, artifacts);
  await harness.send({
    ...frameBase(),
    type: 'apply-prepared',
    actionId,
    previewId: prepared.previewId,
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'result') throw new TypeError('Expected apply result');
  return event;
}

function managedLedger(adapter: FakeAdapter) {
  const ledgerEntry = adapter.state.worldbooks
    .flatMap((worldbook) => worldbook.entries)
    .find((candidate) => candidate.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
  if (!ledgerEntry) throw new TypeError('Expected managed ledger');
  const ledger = decodeWorkshopTavernLedgerEntry(ledgerEntry);
  if (!ledger) throw new TypeError('Expected decodable managed ledger');
  return ledger;
}

function managedComponentSelection(adapter: FakeAdapter) {
  const ledgerEntry = adapter.state.worldbooks
    .flatMap((worldbook) => worldbook.entries)
    .find((candidate) => candidate.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
  if (!ledgerEntry) throw new TypeError('Expected managed ledger');
  const inspected = inspectWorkshopTavernComponentSelectionEntry(ledgerEntry);
  if (inspected.status !== 'valid') {
    throw new TypeError('Expected current component selection');
  }
  return inspected.data;
}

function tamperBeforeFinalCapture(
  adapter: FakeAdapter,
  tamper: () => void,
): void {
  adapter.beforeWorldbookReplacement = () => {
    adapter.beforeWorldbookReplacement = null;
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      tamper();
    };
  };
}

/** The final capture fails with `failure` every time it is read. */
function failFinalCapture(adapter: FakeAdapter, failure: unknown): void {
  tamperBeforeFinalCapture(adapter, () => { adapter.scanError = failure; });
}

/**
 * The final capture fails once with `failure`. `beforeRecovery` runs just
 * before the recovery readback, which then reads the adapter's state again.
 */
function failFinalCaptureOnce(
  adapter: FakeAdapter,
  failure: unknown,
  beforeRecovery: () => void = () => undefined,
): void {
  tamperBeforeFinalCapture(adapter, () => {
    adapter.scanError = failure;
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      adapter.scanError = null;
      beforeRecovery();
    };
  });
}

/**
 * Holds the recovery readback in flight until `release` resolves. Call it right
 * before an apply whose final capture fails once: the apply scans for its
 * preflight, its final capture, then its recovery.
 */
function holdRecoveryReadback(adapter: FakeAdapter) {
  const started = deferred<void>();
  const release = deferred<void>();
  const scanOwnership = adapter.scanOwnership.bind(adapter);
  const recoveryScan = adapter.scanCount + 3;
  adapter.scanOwnership = async () => {
    if (adapter.scanCount + 1 === recoveryScan) {
      started.resolve();
      await release.promise;
    }
    return scanOwnership();
  };
  return { started: started.promise, release: release.resolve };
}

function finalCaptureTimeout() {
  return new WorkshopTavernAdapterError({
    stage: 'content-projection',
    field: 'worldbook-entry',
    reason: 'host-operation-timeout',
  });
}

beforeEach(() => { failureReports.splice(0); });

describe('Workshop Tavern controller', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('prepares removal from 60 installed mods while preserving retained content and identities', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    const template = managedRegexPlan(initial.snapshotId, [0]);
    const releases = Array.from({ length: 60 }, (_, index) => ({
      ...template.evidence[0]!,
      packageId: `mod:scale-${index}.example`,
    }));
    const packages = releases.map((release, packageIndex) => {
      const identity = planRelease(release);
      const entries = Array.from({ length: 12 }, (_, index) => {
        const entryId = `entry_01890d57-02d8-7cc1-98a1-${String(packageIndex * 12 + index).padStart(12, '0')}`;
        registerSignedEntry(identity, entryId, {
          entryId, kind: 'regex', defaultEnabled: true, content: signedRegex(0, '1.0.0'),
        });
        return { entryId, kind: 'regex' as const, enabled: true, body: { mode: 'restore-signed' as const } };
      });
      return { release: identity, installationOwnership: 'manual' as const, entries };
    });
    await apply(harness, currentPlan({
      ...template, evidence: releases, target: { ...template.target, packages },
    }), 'action_install_large_inventory');

    // A local display rename and edited body remain owned through the ledger.
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: harness.adapter.state.regexes.map((regex) => ({
        ...regex, scriptName: 'My renamed rule', replaceString: `My edit ${regex.id}`,
      })),
    };
    const removed = managedLedger(harness.adapter).packages[0]!;
    const removedIds = new Set(removed.entries.flatMap((entry) => entry.kind === 'regex' ? [entry.regexId] : []));
    const retained = harness.adapter.state.regexes.filter(({ id }) => !removedIds.has(id));
    const snapshot = await capture(harness);
    const result = await apply(harness, removalPlan(snapshot.snapshotId, [removed.packageId]), 'action_remove_large_inventory', []);

    expect(result.partial).toBe(false);
    expect(managedLedger(harness.adapter).packages.map(({ packageId }) => packageId))
      .toEqual(releases.slice(1).map(({ packageId }) => packageId));
    expect(harness.adapter.state.regexes).toEqual(retained);
  }, 30_000);

  it('prepares and applies a plan without SubtleCrypto', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_http_01');
    const first = managedLedger(harness.adapter);
    await capture(harness);
    expect(managedLedger(harness.adapter).installationId).toBe(first.installationId);
  });

  it('does not assign or preserve a Regex ID claimed by multiple ledger entries', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, managedRegexPlan(initial.snapshotId, [0, 1]), 'action_install_aliased_ledger');
    const baseline = await capture(harness);
    const preservation = managedRegexPlan(baseline.snapshotId, [0, 1], { bodyMode: 'preserve-current' });
    const ledger = managedLedger(harness.adapter);
    const sharedId = harness.adapter.state.regexes[0]!.id;
    const conflictingLedger = workshopTavernInstallationLedgerCodec.encode({
      ...ledger,
      packages: ledger.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => entry.kind === 'regex' ? { ...entry, regexId: sharedId } : entry),
      })),
    });
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? {
          ...entry, extra: { ...entry.extra, [WORKSHOP_TAVERN_EXTRA_KEY]: conflictingLedger },
        } : entry),
      })),
    };
    const conflicted = await capture(harness);
    expect(conflicted.regexes.find(({ regex }) => regex.id === sharedId)?.managed).toBeNull();
    const before = clone(harness.adapter.state);
    const writes = harness.adapter.calls.length;
    await expect(prepare(harness, { ...preservation, snapshotId: conflicted.snapshotId }, []))
      .rejects.toThrow('Expected prepared');
    expect(harness.adapter.calls).toHaveLength(writes);
    expect(harness.adapter.state).toEqual(before);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each(['worldbook', 'character'] as const)(
    'migrates a legacy %s name in place without restoring edited content',
    async (entryKind) => {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId, { entryKind }), 'action_install_names_01');
      const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
      const legacyName = `[MOD][Example][1.0.0][${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`;
      const legacy = { ...installed, name: legacyName, content: 'my edited content', enabled: false };
      delete legacy.extra;
      const legacyLedger = managedLedger(harness.adapter);
      harness.adapter.state = {
        ...harness.adapter.state,
        worldbooks: harness.adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: book.entries.map((entry) => entry.uid === installed.uid ? legacy
            : entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? {
                ...entry,
                extra: {
                  ...entry.extra,
                  [WORKSHOP_TAVERN_EXTRA_KEY]: { schemaVersion: 1, data: legacyLedger },
                },
              } : entry),
        })),
      };
      const beforeRead = clone(harness.adapter.state);
      const snapshot = await capture(harness);
      expect(harness.adapter.state).toEqual(beforeRead);
      expect(snapshot.worldbookEntries[0]?.managed).toMatchObject({ packageId, entryId, kind: entryKind });
      await apply(harness, plan(snapshot.snapshotId, {
        entryKind, enabled: false, bodyMode: 'preserve-current',
      }), 'action_migrate_names_01', []);
      const migrated = harness.adapter.state.worldbooks[0]!.entries[0]!;
      expect(migrated).toEqual({
        ...legacy,
        name: '[MOD][Example][1.0.0][示例世界书]',
        extra: {
          daoyuanWorkshopEntry: {
            schemaVersion: 1,
            data: { packageId, version: '1.0.0', artifactSha256, entryId, kind: entryKind },
          },
        },
      });
      const next = await capture(harness);
      await apply(harness, plan(next.snapshotId, {
        entryKind, enabled: false, bodyMode: 'preserve-current',
      }), 'action_repeat_names_01', []);
      expect(harness.adapter.state.worldbooks[0]!.entries).toHaveLength(3);
      expect(harness.adapter.state.worldbooks[0]!.entries[0]).toEqual(migrated);
    },
  );

  it('accounts for skipped primary entries without blocking the installation', async () => {
    const harness = createHarness();
    const allowed = reportSkippedEntries(harness.adapter);

    const snapshot = await capture(harness);

    expect(snapshot.unusableItems).toEqual([{
      scope: 'primaryWorldbook', position: 1, id: 0, name: 'Third-party 0', enabled: true,
    }]);
    expect(snapshot.coverage.primaryWorldbook).toBe(true);
    expect(snapshot.diagnostics).toEqual([]);
    expect(allowed.get(harness.adapter.state.bindings.primary!)).toBe(true);
    await apply(harness, plan(snapshot.snapshotId), 'action_install_with_skipped_01');
  });

  it('accounts for unusable Regex of every collection in one list', async () => {
    const adapter = new FakeAdapter();
    const unusableItems = (['characterRegexes', 'globalRegexes', 'presetRegexes'] as const)
      .map((scope, index) => ({
        scope, position: index + 1, id: `unusable-${index}`, name: `Unusable ${index}`, enabled: index !== 1,
      }));
    adapter.state = { ...adapter.state, unusableItems };

    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.unusableItems).toEqual(unusableItems);
    expect(snapshot.coverage).toMatchObject({
      characterRegexes: true, globalRegexes: true, presetRegexes: true,
    });
  });

  it('accounts for every skipped entry', async () => {
    const harness = createHarness();
    reportSkippedEntries(harness.adapter, 20);

    const { unusableItems } = await capture(harness);

    expect(unusableItems.map(({ position }) => position))
      .toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
  });

  it('keeps every managed Worldbook entry strict', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_strict_managed_01');
    const allowed = reportSkippedEntries(harness.adapter);
    const managedName = harness.adapter.state.worldbooks[0]!.name;

    await capture(harness);
    await readWorkshopTavernRuntimeContent(harness.adapter);

    expect(allowed.get(managedName)).toBe(false);
  });

  it.each([
    ['applies the plan when no skipped entry shares its UID', 8, 'result'],
    ['refuses the plan before any write when a skipped entry shares its UID', 7, 'failure'],
  ] as const)('%s', async (_label, skippedUid, outcome) => {
    const harness = createHarness();
    const { extra: _extra, ...userEntry } = { ...entry(), uid: 7, name: 'User lore' };
    void _extra;
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [userEntry] }],
    };
    const read = harness.adapter.readWorldbook.bind(harness.adapter);
    harness.adapter.readWorldbook = async (name: string) => ({
      ...await read(name),
      ...(name === 'User Primary'
        ? { unusableItems: [{ position: 2, id: skippedUid, name: 'Twin', enabled: true }] }
        : {}),
    });
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(plan(snapshot.snapshotId), [{
      sourceId: snapshot.worldbookEntries[0]!.sourceId,
      enabled: false,
    }]);

    if (outcome === 'result') {
      await apply(harness, selectedPlan, 'action_apply_distinct_uid_01');
      expect(harness.adapter.state.worldbooks[0]?.entries[0]?.enabled).toBe(false);
      return;
    }
    const writes = harness.adapter.calls.length;
    await expect(prepare(harness, selectedPlan)).rejects.toThrow();
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'verification-failed' });
    expect(harness.adapter.calls).toHaveLength(writes);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('treats a deleted primary Worldbook as none and reports it', async () => {
    const harness = createHarness();
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'Deleted Primary' },
    };

    const snapshot = await capture(harness);

    expect(snapshot.worldbookEntries).toEqual([]);
    expect(snapshot.diagnostics).toEqual([{ code: 'primary-worldbook-missing' }]);
    await expect(readWorkshopTavernRuntimeContent(harness.adapter))
      .resolves.toMatchObject({ enabledBuiltinEntryUids: [], worldbookNames: [] });
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-with-deleted-primary');
    expect(projectWorkshopTavernRuntimeContent(harness.runtimeRefreshes.at(-1)!))
      .toEqual(await readWorkshopTavernRuntimeContent(harness.adapter));
  });

  it('turns script features off when no one can read the script collection', async () => {
    const harness = createHarness();
    harness.adapter.captureCharacterScripts = async () => {
      throw new WorkshopTavernAdapterError({
        stage: 'content-projection', field: 'character-scripts', reason: 'schema-invalid',
      });
    };

    const snapshot = await capture(harness);

    expect(snapshot.coverage.characterScripts).toBe(false);
    expect(snapshot.diagnostics).toEqual([{ code: 'third-party-scripts-unreadable' }]);
  });

  it('still fails a capture when the bridge returns a malformed script response', async () => {
    const harness = createHarness();
    harness.adapter.captureCharacterScripts = async () => {
      throw new WorkshopTavernAdapterError({
        stage: 'content-projection', field: 'character-scripts', reason: 'character-response-invalid',
      });
    };

    await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'action_capture_0002' });

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'host-incompatible' });
    expect(reportedOperations()).toContain('snapshot capture');
  });

  it('uses entry metadata after a display rename and rejects conflicting metadata', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_metadata_01');
    const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
    expect(installed.name).toBe('[MOD][Example][1.0.0][示例世界书]');
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.uid === installed.uid
          ? { ...entry, name: 'my readable name' } : entry),
      })),
    };
    const renamed = await capture(harness);
    expect(renamed.worldbookEntries[0]?.managed).toMatchObject({ packageId, entryId, artifactSha256 });
    expect(renamed.diagnostics).toEqual([]);
    expect((await readWorkshopTavernRuntimeContent(harness.adapter)).entities).toMatchObject([{ entryId }]);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.uid === installed.uid ? {
          ...entry,
          name: `[MOD][Example][1.0.0][${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`,
          extra: { daoyuanWorkshopEntry: { schemaVersion: 999, data: {} } },
        } : entry),
      })),
    };
    await expect(readWorkshopTavernRuntimeContent(harness.adapter))
      .rejects.toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
    const invalid = await capture(harness);
    const before = harness.adapter.calls.length;
    await expect(prepare(harness, plan(invalid.snapshotId)))
      .rejects.toThrow('Expected prepared');
    expect(harness.adapter.calls).toHaveLength(before);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('keeps same-named entries distinct and preserves brackets in their titles', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    const entryIds = [entryId, managedRegexEntryIds[0]];
    const selectedPlan = plan(initial.snapshotId, { entryIds });
    for (const entryId of entryIds) registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId, kind: 'worldbook', defaultEnabled: true,
      content: { displayName: '示例[同名]', images: [], worldbook: signedWorldbook() },
    });
    await apply(harness, selectedPlan, 'action_install_same_names_01');
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries.map(({ entry }) => entry.name))
      .toEqual(['[MOD][Example][1.0.0][示例[同名]]', '[MOD][Example][1.0.0][示例[同名]]']);
    expect(snapshot.worldbookEntries.map(({ managed }) => managed?.entryId)).toEqual(entryIds);
    expect(new Set(snapshot.worldbookEntries.map(({ entry }) => entry.uid)).size).toBe(2);
    await apply(harness, removalPlan(snapshot.snapshotId, [packageId]), 'action_remove_same_names_01', []);
    expect(harness.adapter.state.worldbooks[0]!.entries).toHaveLength(2);
  });

  it.each(['hash', 'kind', 'duplicate'] as const)(
    'rejects %s contradictions in entry metadata without writing',
    async (contradiction) => {
        const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_contradiction_01');
      const installed = harness.adapter.state.worldbooks[0]!.entries[0]!;
      harness.adapter.state = {
        ...harness.adapter.state,
        worldbooks: harness.adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: contradiction === 'duplicate'
            ? [...book.entries, { ...installed, uid: 100 }]
            : book.entries.map((entry) => entry.uid !== installed.uid ? entry : {
                ...entry,
                extra: { daoyuanWorkshopEntry: {
                  schemaVersion: 1,
                  data: {
                    packageId, version: '1.0.0', entryId,
                    artifactSha256: contradiction === 'hash'
                      ? `${artifactSha256.slice(0, 16)}${'b'.repeat(48)}` : artifactSha256,
                    kind: contradiction === 'kind' ? 'character' : 'worldbook',
                  },
                } },
              }),
        })),
      };
      const snapshot = await capture(harness);
      const before = harness.adapter.calls.length;
      await expect(prepare(harness, plan(snapshot.snapshotId))).rejects.toThrow('Expected prepared');
      expect(harness.adapter.calls).toHaveLength(before);
      await expect(readWorkshopTavernRuntimeContent(harness.adapter))
        .rejects.toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it.each(['preflight', 'readback'] as const)(
    'detects metadata loss during %s',
    async (phase) => {
        const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_metadata_loss_01');
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId, { bodyMode: 'preserve-current', enabled: false }), []);
      const removeMetadata = () => {
        harness.adapter.state = {
          ...harness.adapter.state,
          worldbooks: harness.adapter.state.worldbooks.map((book) => ({
            ...book,
            entries: book.entries.map((entry) => {
              if (!entry.name.startsWith('[MOD]')) return entry;
              const withoutMetadata = { ...entry };
              delete withoutMetadata.extra;
              return withoutMetadata;
            }),
          })),
        };
      };
      harness.adapter.calls.length = 0;
      if (phase === 'preflight') removeMetadata();
      else tamperBeforeFinalCapture(harness.adapter, removeMetadata);
      await harness.send({
        ...frameBase(), type: 'apply-prepared',
        actionId: 'action_apply_metadata_loss_01', previewId: prepared.previewId,
      });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: phase === 'preflight' ? 'stale' : 'partial-apply',
        partial: phase === 'readback',
      });
      if (phase === 'preflight') expect(harness.adapter.calls).toEqual([]);
      if (phase === 'readback') {
        expect(reportedOperations()).toContain('prepared apply');
      } else expect(failureReports).toEqual([]);
    },
  );

  it('pins the modal session and permanently invalidates a role switch', async () => {
    const harness = createHarness();
    await harness.controller.pinCurrentCharacter(
      (event) => harness.emitted.push(event),
    );
    await capture(harness);
    harness.adapter.state = {
      ...harness.adapter.state,
      characterId: 'other-character.png',
    };

    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'session-invalidated',
      reason: 'character-changed',
    });
    harness.adapter.state = {
      ...harness.adapter.state,
      characterId: 'character-avatar.png',
    };
    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_0002',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'session-invalid',
      partial: false,
    });
  });

  it('ignores a chat reload while the pinned character is unchanged', async () => {
    const harness = createHarness();
    await harness.controller.pinCurrentCharacter(
      (event) => harness.emitted.push(event),
    );
    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );
    await capture(harness);

    expect(harness.emitted.at(-1)?.type).toBe('snapshot');
  });

  it.each(['pin', 'change'] as const)(
    'keeps a rejected in-flight character %s silent after teardown',
    async (operation) => {
      const harness = createHarness();
      if (operation === 'change') {
        await harness.controller.pinCurrentCharacter(
          (event) => harness.emitted.push(event),
        );
      }
      let rejectRead!: (error: unknown) => void;
      harness.adapter.getCurrentCharacterId = () => new Promise<string>(
        (_resolve, reject) => {
          rejectRead = reject;
        },
      );
      const pending = operation === 'pin'
        ? harness.controller.pinCurrentCharacter(
            (event) => harness.emitted.push(event),
          )
        : harness.controller.handleCharacterChange(
            (event) => harness.emitted.push(event),
          );

      harness.controller.invalidate();
      rejectRead(new Error('session teardown'));
      await pending;

      expect(failureReports).toEqual([]);
      expect(harness.emitted).toEqual([]);
    },
  );

  it('derives snapshot coverage from the capabilities captured this time', async () => {
    const adapter = new FakeAdapter();
    adapter.failGlobalRegex = true;
    const harness = createHarness(adapter);

    const snapshot = await capture(harness);

    expect(snapshot.coverage).toEqual({
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: false,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
      characterScripts: false,
      scriptExecution: false,
    });
    expect(snapshot.environment.runtime).toEqual({
      sillyTavernVersion: '1.18.0',
      tavernHelperVersion: '4.8.19',
    });
  });

  it('preserves required content and the next optional scope when global count exceeds remaining capacity', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [builtinRegex(0, 'Required character content')],
      externalRegexes: [
        ...Array.from({ length: 16_384 }, (_, index) => ({
          scope: 'global' as const,
          regex: { ...builtinRegex(1, 'Global content'), id: `global-${index}` },
        })),
        { scope: 'preset', regex: builtinRegex(2, 'Active preset content') },
      ],
    };

    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.regexes).toMatchObject([
      { regex: { replaceString: 'Required character content' } },
    ]);
    expect(snapshot.externalRegexes).toMatchObject([
      { scope: 'preset', regex: { replaceString: 'Active preset content' } },
    ]);
    expect(snapshot.coverage).toMatchObject({ globalRegexes: false, presetRegexes: true });
  });

  describe('optional scope canonical byte capacity', () => {
    let adapter: FakeAdapter | undefined;

    beforeEach(async () => {
      adapter = new FakeAdapter();
      adapter.state = {
        ...adapter.state,
        regexes: [builtinRegex(0, 'Required character content')],
        externalRegexes: [
          ...Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes / (1_024 * 1_024) + 1 }, (_, index) => ({
            scope: 'global' as const,
            regex: { ...builtinRegex(1, 'x'.repeat(1_024 * 1_024)), id: `global-${index}` },
          })),
          { scope: 'preset', regex: builtinRegex(2, 'Active preset content') },
        ],
      };

      // Prepare the fake host read before timing the real controller capture.
      const globalRegexes = await adapter.readGlobalRegexes();
      adapter.readGlobalRegexes = async () => globalRegexes;
    });

    afterEach(() => {
      adapter = undefined;
    });

    it('omits a whole optional scope that exceeds canonical byte capacity', async () => {
      if (!adapter) throw new Error('Capacity fixture is unavailable');
      const snapshot = await capture(createHarness(adapter));

      expect(snapshot.regexes).toHaveLength(1);
      expect(snapshot.externalRegexes).toMatchObject([
        { scope: 'preset', regex: { replaceString: 'Active preset content' } },
      ]);
      expect(snapshot.coverage).toMatchObject({ globalRegexes: false, presetRegexes: true });
    });
  });

  it('returns a successful apply when new required content displaces optional Regex coverage', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      externalRegexes: Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.entries }, (_, index) => ({
        scope: 'global' as const,
        regex: { ...builtinRegex(0, 'External content'), id: `global-${index}` },
      })),
    };
    const harness = createHarness(adapter);
    const before = await capture(harness);
    expect(before.coverage.globalRegexes).toBe(true);

    const result = await apply(harness, plan(before.snapshotId), 'apply_capacity_0123456789');
    const after = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);

    expect(result.partial).toBe(false);
    expect(after.installation?.packages).toHaveLength(1);
    expect(after.worldbookEntries).toHaveLength(1);
    expect(after.coverage.globalRegexes).toBe(false);
    expect(after.externalRegexes).toEqual([]);
  }, 30_000);

  describe('installation snapshot capacity', () => {
    // The four package shapes and artifact sizes that exposed #421.
    const shapes = [
      { entries: 6, contentBytes: 2_794_756, artifactBytes: 16_780_366, script: false },
      { entries: 5, contentBytes: 3_337_628, artifactBytes: 16_781_005, script: false },
      { entries: 5, contentBytes: 2_740_001, artifactBytes: 16_504_028, script: true },
      { entries: 5, contentBytes: 2_794_751, artifactBytes: 16_779_946, script: true },
    ];

    function addCapacityPackage(snapshot: Awaited<ReturnType<typeof capture>>, index: number) {
      const shape = shapes[index]!;
      const release: WorkshopTavernReleaseIdentityV1 = {
        packageId: `mod:publisher.capacity_${index}`,
        version: '1.0.0',
        artifact: {
          sha256: String(index + 1).repeat(64), byteLength: shape.artifactBytes,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256: String(index + 5).repeat(64),
      };
      const targetEntries = Array.from({ length: shape.entries }, (_, entryIndex) => {
        const id = `entry_capacity_${index}_${entryIndex}`;
        registerSignedEntry(planRelease(release), id, {
          entryId: id, kind: 'worldbook', defaultEnabled: true,
          content: {
            displayName: `Capacity ${entryIndex}`, images: [],
            worldbook: { ...signedWorldbook(), content: 'x'.repeat(shape.contentBytes) },
          },
        });
        return { entryId: id, kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } };
      });
      if (shape.script) {
        registerSignedEntry(planRelease(release), `entry_capacity_script_${index}`, {
          entryId: `entry_capacity_script_${index}`, kind: 'script', defaultEnabled: false,
          content: { ...signedScript(0, '1.0.0'), enabled: false, content: 'x'.repeat(2_795_018) },
        });
        targetEntries.push({ entryId: `entry_capacity_script_${index}`, kind: 'script', enabled: false,
          body: { mode: 'restore-signed' } });
      }
      const source = capturedSourcePackages(snapshot);
      return currentPlan({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256 },
        evidence: [release],
        source: { componentSelection: capturedComponentSelection(snapshot), packages: source,
          cardRegexes: [], primaryWorldbooks: [] },
        target: {
          componentSelection: capturedComponentSelection(snapshot), cardRegexes: [], primaryWorldbooks: [],
          packages: [
            ...source.map(pkg => ({ ...pkg, installationOwnership: 'manual',
              entries: pkg.entries.map(entry => ({ ...entry, body: { mode: 'preserve-current' } })) })),
            { release: planRelease(release), installationOwnership: 'manual', entries: targetEntries },
          ],
        },
      });
    }

    it('captures the four-package installation and reads it again without repeating writes', async () => {
      const { adapter, host, harness } = scriptHarness();
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 0, extra: {},
          name: 'Local lore', content: 'p'.repeat(737_963) }] }],
        regexes: [builtinRegex(0, 'r'.repeat(1_491_000))],
      };
      let snapshot = await capture(harness);
      for (let index = 0; index < shapes.length; index += 1) {
        const selectedPlan = addCapacityPackage(snapshot, index);
        const result = await apply(harness, selectedPlan, `capacity_apply_${index}`);
        expect(result.partial).toBe(false);
        snapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
        expect(snapshot.installation).toMatchObject({ revision: index + 1 });
        expect(snapshot.installation?.packages).toHaveLength(index + 1);
        if (index === 3) expect(result.snapshotBytes.byteLength).toBeGreaterThan(64 * 1_024 * 1_024);
        const writes = [...adapter.calls];
        harness.emitted.length = 0;
        const fresh = await capture(harness);
        expect(fresh.installation).toEqual(snapshot.installation);
        expect(fresh.worldbookEntries).toHaveLength(snapshot.worldbookEntries.length);
        expect(fresh.scripts.map(({ script }) => ({ enabled: script.enabled, content: script.content })))
          .toEqual(snapshot.scripts.map(({ script }) => ({ enabled: script.enabled, content: script.content })));
        expect(adapter.calls).toEqual(writes);
        snapshot = fresh;
      }
      expect(snapshot.worldbookEntries).toHaveLength(22);
      expect(snapshot.regexes[0]?.regex.replaceString).toHaveLength(1_491_000);
      expect(snapshot.scripts).toHaveLength(2);
      expect(snapshot.scripts.every(({ script }) => !script.enabled && script.content.length === 2_795_018)).toBe(true);
      expect(managedLedger(adapter)).toMatchObject({ revision: 4 });
      expect(storedScripts(host)).toHaveLength(2);
    }, 60_000);

    it('rejects a target exceeding canonical bytes before any writes, including retained local content', async () => {
      const adapter = new FakeAdapter();
      adapter.state = { ...adapter.state, regexes: [
        ...Array.from({ length: 6 }, (_, index) => ({
          ...builtinRegex(0, '\u0000'.repeat(WORKSHOP_TAVERN_READ_LIMITS.text)), id: `local_${index}`,
        })),
        builtinRegex(1, 'x'.repeat(1_024 * 1_024)),
      ] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = addCapacityPackage(snapshot, 0);
      await harness.send({ ...frameBase(), type: 'prepare-apply', actionId: 'capacity_overflow',
        plan: selectedPlan, registrySnapshot: registrySnapshotTransfer(), artifacts: [artifactTransfer(selectedPlan)] });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      expect(adapter.calls).toEqual([]);
      expect(adapter.state.worldbooks).toEqual([]);
      expect(failureReports).toEqual([]);
    }, 30_000);

    it('counts retained unusable items when refusing a target above the record cap', async () => {
      const adapter = new FakeAdapter();
      reportSkippedEntries(adapter);
      adapter.state = { ...adapter.state, regexes: Array.from(
        { length: WORKSHOP_TAVERN_READ_LIMITS.entries - 1 },
        (_, index) => ({ ...builtinRegex(0, ''), id: `local_${index}` }),
      ) };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      await harness.send({ ...frameBase(), type: 'prepare-apply', actionId: 'capacity_records',
        plan: selectedPlan, registrySnapshot: registrySnapshotTransfer(), artifacts: [artifactTransfer(selectedPlan)] });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      expect(adapter.calls).toEqual([]);
      expect(failureReports).toEqual([]);
    }, 30_000);

    it.each([
      { extraRecords: 0, stage: 'target-materialization' },
      { extraRecords: 1, stage: 'snapshot-encoding' },
    ] as const)('rechecks local collection growth at $stage before the first write', async ({ extraRecords, stage }) => {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId));
      adapter.state = { ...adapter.state, regexes: Array.from(
        { length: WORKSHOP_TAVERN_READ_LIMITS.entries + extraRecords },
        (_, index) => ({ ...builtinRegex(0, ''), id: `local_${index}` }),
      ) };
      await harness.send({ ...frameBase(), type: 'apply-prepared', actionId: 'capacity_fresh_records',
        previewId: prepared.previewId });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage, field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      // The same refusal as preparation: not a host fault for the console or Sentry.
      expect(failureReports).toEqual([]);
      expect(adapter.calls).toEqual([]);
      adapter.state = { ...adapter.state, regexes: [] };
      expect((await capture(harness)).installation).toBeNull();
      expect(adapter.calls).toEqual([]);
    }, 30_000);

    it('budgets fresh preserved script runtime state before writing', async () => {
      const { adapter, host, harness } = scriptHarness();
      const initial = await capture(harness);
      await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'capacity_install_script');
      adapter.state = { ...adapter.state, regexes: Array.from({ length: 6 }, (_, index) => ({
        ...builtinRegex(0, '\u0000'.repeat(index < 5
          ? WORKSHOP_TAVERN_READ_LIMITS.text : Math.floor(23 * 1_024 * 1_024 / 6))),
        id: `local_${index}`,
      })) };
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, addCapacityPackage(snapshot, 0));
      editCharacterScripts(host, scripts => { scripts[0]!.info = 'i'.repeat(2 * 1_024 * 1_024); });
      const writes = [...adapter.calls];
      await harness.send({ ...frameBase(), type: 'apply-prepared', actionId: 'capacity_fresh_script',
        previewId: prepared.previewId });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', partial: false,
        diagnostic: { stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded' },
      });
      // The same refusal as preparation: not a host fault for the console or Sentry.
      expect(failureReports).toEqual([]);
      expect(adapter.calls).toEqual(writes);
      expect(managedLedger(adapter).revision).toBe(1);
    }, 30_000);
  });

  it('rejects required content above the expanded record capacity without writing', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: Array.from({ length: 16_385 }, (_, index) => ({
        ...builtinRegex(0, 'Required content'), id: `required-${index}`,
      })),
    };
    const harness = createHarness(adapter);

    await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'capture_over_capacity' });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', partial: false, diagnostic: { field: 'snapshot' },
    });
    expect(adapter.regexMutations).toEqual([]);
    expect(reportedOperations()).toContain('snapshot capture');
  });

  it('keeps Regex execution unknown when the environment capture fails', async () => {
    const adapter = new FakeAdapter();
    adapter.failEnvironment = true;
    const snapshot = await capture(createHarness(adapter));

    expect(snapshot.coverage).toMatchObject({
      runtime: false,
      extensions: false,
      regexExecution: false,
    });
    expect(snapshot.environment).toEqual({
      runtime: null,
      extensions: [],
      regexExecution: null,
      scriptExecution: null,
    });
  });

  it('emits safe capture diagnostics without host content', async () => {
    const adapter = new FakeAdapter();
    const adapterError = new WorkshopTavernAdapterError(
      {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
      { cause: new Error('secret正文 from Private Regex') },
    );
    adapter.scanError = adapterError;
    const harness = createHarness(adapter);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_diagnostic_01',
    });

    // The scan failed, so the Ledger was never obtained; it is not an empty installation.
    expect(failureReports).toHaveLength(1);
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'snapshot capture',
      error: adapterError,
      actionId: 'action_capture_diagnostic_01',
      // The action's ID traces every report of this capture.
      traceId: 'action_capture_diagnostic_01',
      reason: 'size-limit-exceeded',
      fingerprint: ['tavern', 'snapshot capture', 'size-limit-exceeded', '-'],
      diagnostics: expect.objectContaining({ ledger: { status: 'not-read' } }),
    }));

    expect(harness.emitted.at(-1)).toEqual({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'failure',
      actionId: 'action_capture_diagnostic_01',
      code: 'host-incompatible',
      partial: false,
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
      // The page receives the same Ledger fact the Tavern runtime reported.
      evidence: { ledger: { status: 'not-read' } },
    });
  });

  it('reports an undefined adapter exception without replacing its value', async () => {
    const adapter = new FakeAdapter();
    adapter.scanError = undefined;
    const harness = createHarness(adapter);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_undefined_01',
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
    });
    expect(failureReports).toEqual([expect.objectContaining({
      operation: 'snapshot capture', traceId: 'action_capture_undefined_01', error: undefined,
    })]);
  });

  it('installs once in commit order and returns the replayed outcome', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);

    const applyMessage = {
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_000001',
      previewId: prepared.previewId,
    } as const;
    await harness.send(applyMessage);

    const firstOutcome = harness.emitted.at(-1);
    expect(firstOutcome?.type).toBe('result');
    expect(harness.adapter.calls).toEqual([
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ]);
    expect(harness.runtimeRefreshes).toHaveLength(1);
    const callCount = harness.adapter.calls.length;

    await harness.send(applyMessage);
    const replayedOutcome = harness.emitted.at(-1);
    expect(replayedOutcome?.type).toBe('result');
    if (firstOutcome?.type !== 'result' || replayedOutcome?.type !== 'result') {
      throw new TypeError('Expected replayed apply outcomes');
    }
    expect(replayedOutcome).toMatchObject({
      sourceSnapshotId: firstOutcome.sourceSnapshotId,
      snapshotId: firstOutcome.snapshotId,
    });
    expect(replayedOutcome.snapshotBytes).toEqual(firstOutcome.snapshotBytes);
    expect(harness.adapter.calls).toHaveLength(callCount);
    expect(harness.runtimeRefreshes).toHaveLength(1);
  });

  it('round-trips the encoded ledger selection through the real host adapter', async () => {
    const worldbooks = new Map<string, readonly unknown[]>();
    let bindings: WorkshopTavernCharacterBindings = {
      primary: null,
      additional: [],
    };
    const host = {
      getCurrentCharacterId: () => 'character-avatar.png',
      getCurrentCharacterName: () => 'Character',
      getWorldbookNames: () => [...worldbooks.keys()],
      getCharWorldbookNames: () => clone(bindings),
      getWorldbook: (name: unknown) => clone(worldbooks.get(String(name)) ?? []),
      readWorkshopWorldbookSnapshot: (name: unknown) => {
        const entries = worldbooks.get(String(name));
        return entries === undefined
          ? { status: 'absent' }
          : {
              status: 'present',
              raw: { entries: clone(entries) },
              entries: clone(entries),
            };
      },
      captureWorkshopCharacterRegexes: () => ({
        target: { sessionIndex: 1, avatar: 'character-avatar.png' },
        rawRegexes: [],
      }),
      captureWorkshopRegexExecution: () => ({
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      }),
      getWorkshopGlobalRegexes: () => [],
      getWorkshopPresetRegexes: () => [],
      mutateWorkshopCharacterRegexes: () => undefined,
      setWorkshopWorldbookEntriesEnabled: () => undefined,
      createOrReplaceWorldbook: (
        name: unknown,
        entries: unknown,
      ) => {
        worldbooks.set(String(name), clone(entries as readonly unknown[]));
      },
      rebindWorkshopCharacterWorldbooks: (
        _characterId: unknown,
        expected: unknown,
        target: unknown,
      ) => {
        if (!sameFixtureJson(bindings, expected)) {
          throw new WorkshopTavernMutationConflictError();
        }
        bindings = clone(target as WorkshopTavernCharacterBindings);
      },
    };
    const controller = new WorkshopTavernController({
      adapter: createSillyTavernWorkshopAdapter(host),
      artifactVerifier: {
        verify: async ({ plan: selectedPlan, artifacts }) => (
          verifiedTransportFor(selectedPlan, artifacts)
        ),
      },
      channelId,
      sessionNonce,
      releaseId: 'local-test',
      generation: 1,
      createOpaqueId: (() => {
        let nextId = 0;
        return () => `opaque_real_${String(++nextId).padStart(8, '0')}`;
      })(),
      createInstallationId: () => installationId,
    });
    const emitted: WorkshopTavernHostMessage[] = [];
    const send = async (message: WorkshopTavernFrameMessage) => {
      await controller.handle(message, (event) => emitted.push(event));
    };

    await send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_real_capture_01',
    });
    const captured = emitted.at(-1);
    if (captured?.type !== 'snapshot') throw new TypeError('Expected snapshot');
    const snapshot = decodeWorkshopTavernSnapshotBytes(captured.snapshotBytes);
    capturedSnapshots.set(snapshot.snapshotId, snapshot);
    const selectedPlan = plan(snapshot.snapshotId);
    const groupedWorldbookSource = signedWorldbook();
    const groupedWorldbook = {
      ...groupedWorldbookSource,
      extensions: {
        ...groupedWorldbookSource.extensions,
        group: 'weighted-group',
        group_override: true,
        group_weight: 250,
        use_group_scoring: true,
        outlet_name: '剧情出口',
        match_whole_words: true,
        case_sensitive: false,
        automation_id: 'automation-1',
        match_persona_description: true,
        match_character_description: true,
        match_character_personality: true,
        match_character_depth_prompt: true,
        match_scenario: true,
        match_creator_notes: true,
        triggers: ['normal', 'continue'] as Array<'normal' | 'continue'>,
        ignore_budget: true,
      },
    };
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: groupedWorldbook,
      },
    });
    await send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_real_prepare_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    const prepared = emitted.at(-1);
    if (prepared?.type !== 'prepared') throw new TypeError('Expected prepared');
    await send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_real_apply_01',
      previewId: prepared.previewId,
    });

    expect(emitted.at(-1)).toMatchObject({
      type: 'result',
      partial: false,
    });
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const finalWorldbook = await createSillyTavernWorkshopAdapter(host)
      .readWorldbook(managedName);
    const ledgerEntry = finalWorldbook.entries.find(
      ({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
    );
    const managedEntry = finalWorldbook.entries.find(
      ({ name }) => name !== WORKSHOP_TAVERN_LEDGER_ENTRY_NAME
        && name !== WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
    );
    expect(managedEntry).toMatchObject({
      group: 'weighted-group',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      outletName: '剧情出口',
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'automation-1',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'continue'],
      ignoreBudget: true,
    });
    expect(ledgerEntry).toBeDefined();
    expect(ledgerEntry && inspectWorkshopTavernComponentSelectionEntry(ledgerEntry))
      .toMatchObject({
        status: 'valid',
        data: {
          installationId,
          revision: 1,
          selectedComponentIds: [],
        },
      });
  });

  it('fails closed on an incompatible signed entry before any Tavern write', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const baselineWorldbook = signedWorldbook();
    const incompatibleWorldbook = {
      ...baselineWorldbook,
      keys: Array.from(
        { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 },
        (_, index) => `key-${index}`,
      ),
    };
    registerSignedEntry(selectedPlan.target.packages[0]!.release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '示例世界书',
        images: [],
        worldbook: incompatibleWorldbook,
      },
    });

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_incompatible_worldbook_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'target-materialization', field: 'plan' },
    });
    expect(harness.adapter.calls).toEqual([]);
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_prepare_incompatible_worldbook_01',
      error: expect.objectContaining({
        findings: [expect.objectContaining({
          code: 'worldbook_primary_keywords_out_of_range',
        })],
      }),
    }));
  });

  it('leaves an unchanged Worldbook intact while applying an unrelated Regex switch', async () => {
    const adapter = new FakeAdapter();
    const ordinaryRegex = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [ordinaryRegex] };
    const harness = createHarness(adapter);
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_non_writable_preserved_install_01',
    );
    adapter.calls.length = 0;
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, groupWeight: 0 }
            : candidate
        )),
      })),
    };

    const before = clone(adapter.state.worldbooks);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { bodyMode: 'preserve-current' }),
      [ordinaryRegexChange(snapshot, ordinaryRegex, false)],
    );
    await apply(harness, selectedPlan, 'action_apply_switch_skip_worldbook_01', []);

    expect(adapter.state.regexes).toEqual([{ ...ordinaryRegex, enabled: false }]);
    expect(adapter.state.worldbooks).toEqual(before);
  });

  describe('duplicate UIDs in a managed Worldbook', () => {
    const regex = builtinRegex(0, 'ordinary-target');
    let harness: ReturnType<typeof createHarness>;

    beforeEach(async () => {
      harness = createHarness();
      const { adapter } = harness;
      adapter.state = { ...adapter.state, regexes: [regex] };
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId, {
        entryIds: [entryId, 'entry_01890d57-02d8-7cc1-98a1-123456789abd'],
      }), 'action_install_before_uid_collision');
      adapter.calls.length = 0;
    });

    function shareUid(from: 'ordinary' | 'Binding', to: 'Binding' | 'Ledger' | 'second ordinary') {
      const { adapter } = harness;
      const book = adapter.state.worldbooks[0]!;
      const [first, second] = book.entries.filter(({ name }) => name.startsWith('[MOD]'));
      const entries = {
        ordinary: first!,
        'second ordinary': second!,
        Binding: book.entries.find(({ name }) => name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME)!,
        Ledger: book.entries.find(({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)!,
      };
      adapter.state = {
        ...adapter.state,
        worldbooks: [{
          ...book,
          entries: book.entries.map((entry) => entry === entries[to] ? { ...entry, uid: entries[from].uid } : entry),
        }],
      };
    }

    it.each([
      ['ordinary', 'Binding'], ['ordinary', 'Ledger'], ['Binding', 'Ledger'], ['ordinary', 'second ordinary'],
    ] as const)('rejects capture when %s and %s share a UID', async (from, to) => {
      shareUid(from, to);
      await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'capture_duplicate_uid' });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'host-incompatible', partial: false,
        diagnostic: { stage: 'content-projection', field: 'worldbook', reason: 'worldbook-entry-invalid' },
      });
      expect(harness.adapter.calls).toEqual([]);
    });

    it.each([
      ['ordinary', 'Binding', 'Regex switch'], ['Binding', 'Ledger', 'uninstall'],
    ] as const)('rejects a new %s/%s collision before a prepared %s', async (from, to, operation) => {
      const { adapter } = harness;
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, withCardRegexes(
        removalPlan(snapshot.snapshotId, operation === 'uninstall' ? [packageId] : []),
        [ordinaryRegexChange(snapshot, regex, false)],
      ));
      shareUid(from, to);
      const before = clone(adapter.state);

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: 'apply_duplicate_uid',
        previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'write-failed', partial: false,
        diagnostic: { stage: 'apply-preflight', field: 'worldbook', reason: 'worldbook-entry-invalid' },
      });
      expect(adapter.calls).toEqual([]);
      expect(adapter.state.regexes).toEqual(before.regexes);
      expect(adapter.state.worldbooks).toEqual(before.worldbooks);
    });
  });

  it('rejects a binding above the current character Worldbook capacity before any write', async () => {
    const adapter = new FakeAdapter();
    const existingNames = Array.from(
      { length: WORKSHOP_TAVERN_READ_LIMITS.worldbooks },
      (_, index) => `Existing ${index + 1}`,
    );
    adapter.state = {
      ...adapter.state,
      bindings: { primary: null, additional: existingNames },
      worldbooks: existingNames.map((name) => ({ name, entries: [] })),
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_binding_limit_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook-bindings',
        reason: 'target-bindings-not-writable',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.bindings).toEqual({
      primary: null,
      additional: existingNames,
    });
    expect(adapter.state.worldbooks).toHaveLength(
      WORKSHOP_TAVERN_READ_LIMITS.worldbooks,
    );
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('keeps a verified apply successful when runtime refresh fails visibly', async () => {
    const refreshError = new Error('runtime refresh failure');
    const harness = createHarness();
    harness.refreshRuntime = async () => { throw refreshError; };
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_refresh_failure_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(failureReports).toEqual([expect.objectContaining({
      operation: 'post-apply runtime refresh', error: refreshError,
    })]);
  });

  it('delivers the verified result without waiting for runtime refresh', async () => {
    const harness = createHarness();
    const refresh = deferred<void>();
    harness.refreshRuntime = () => refresh.promise;
    const snapshot = await capture(harness);

    const result = await apply(
      harness,
      plan(snapshot.snapshotId),
      'action_apply_hanging_refresh_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(harness.runtimeRefreshes).toHaveLength(1);
    refresh.resolve();
  });

  it('persists automatic installation ownership through the next capture', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    await apply(
      harness,
      plan(snapshot.snapshotId, { installationOwnership: 'automatic' }),
      'action_apply_automatic_ownership_01',
    );

    expect(managedLedger(harness.adapter).packages).toEqual([
      expect.objectContaining({
        packageId,
        installationOwnership: 'automatic',
      }),
    ]);
    const captured = await capture(harness);
    expect(captured.installation?.packages).toEqual([
      expect.objectContaining({
        packageId,
        installationOwnership: 'automatic',
      }),
    ]);
  });

  it('keeps one owned integration across upgrade, downgrade, toggle, and uninstall', async () => {
    const harness = createHarness();
    const firstSnapshot = await capture(harness);
    const firstResult = await apply(
      harness,
      plan(firstSnapshot.snapshotId),
      'action_apply_lifecycle_01',
    );

    const managedName = `DaoYuan Workshop · ${installationId}`;
    const installedWorldbook = harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName);
    const installedUid = installedWorldbook?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.uid;
    expect(installedUid).toBeTypeOf('number');
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 1,
      packages: [{ packageId, version: '1.0.0' }],
    });
    expect(managedComponentSelection(harness.adapter)).toMatchObject({
      installationId,
      revision: 1,
      coreVersion: '5.3.0',
      selectedComponentIds: [],
    });
    expect(decodeWorkshopTavernSnapshotBytes(firstResult.snapshotBytes)
      .componentSelection).toEqual(managedComponentSelection(harness.adapter));

    const upgradeSnapshot = await capture(harness);
    const upgradePlan = plan(upgradeSnapshot.snapshotId, {
      version: '2.0.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(
      harness,
      upgradePlan,
      'action_apply_lifecycle_02',
      [artifactTransfer(upgradePlan)],
    );
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 2,
      packages: [{ packageId, version: '2.0.0' }],
    });
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.uid)
      .toBe(installedUid);

    const downgradeSnapshot = await capture(harness);
    const downgradePlan = plan(downgradeSnapshot.snapshotId);
    await apply(
      harness,
      downgradePlan,
      'action_apply_lifecycle_03',
      [artifactTransfer(downgradePlan)],
    );
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 3,
      packages: [{ packageId, version: '1.0.0' }],
    });

    const disableSnapshot = await capture(harness);
    const disablePlan = plan(disableSnapshot.snapshotId, {
      enabled: false,
      bodyMode: 'preserve-current',
    });
    await apply(
      harness,
      disablePlan,
      'action_apply_lifecycle_04',
      [],
    );
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.enabled)
      .toBe(false);
    expect(managedLedger(harness.adapter).revision).toBe(4);

    const enableSnapshot = await capture(harness);
    await apply(
      harness,
      plan(enableSnapshot.snapshotId, { bodyMode: 'preserve-current' }),
      'action_apply_lifecycle_05',
      [],
    );
    expect(harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName)?.entries
      .find((candidate) => candidate.name.startsWith('[MOD]'))?.enabled)
      .toBe(true);
    expect(managedLedger(harness.adapter).revision).toBe(5);

    const uninstallSnapshot = await capture(harness);
    await apply(
      harness,
      plan(uninstallSnapshot.snapshotId, { installed: false }),
      'action_apply_lifecycle_06',
      [],
    );
    const finalWorldbook = harness.adapter.state.worldbooks
      .find((worldbook) => worldbook.name === managedName);
    expect(finalWorldbook?.entries).toHaveLength(2);
    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: 6,
      packages: [],
    });
    expect(harness.adapter.state.bindings.additional).toContain(managedName);
    expect(harness.adapter.state.worldbooks).toHaveLength(1);
  });

  it('removes ledger-owned packages without release material or sidecar drift', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_removal_only_install_01',
    );
    const installedLedger = managedLedger(harness.adapter);
    const installedSelection = managedComponentSelection(harness.adapter);

    const removalSnapshot = await capture(harness);
    const selectedRemovalPlan = removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
      {
        trustDomain: 'preview',
        generation: '2',
        indexSha256: 'd'.repeat(64),
      },
    );
    const result = await apply(
      harness,
      selectedRemovalPlan,
      'action_apply_removal_only_01',
      [],
    );

    expect(managedLedger(harness.adapter)).toMatchObject({
      revision: installedLedger.revision + 1,
      registry: selectedRemovalPlan.registry,
      packages: [],
    });
    expect(managedComponentSelection(harness.adapter)).toMatchObject({
      installationId: installedSelection.installationId,
      revision: installedSelection.revision + 1,
      coreVersion: installedSelection.coreVersion,
      cardManifestHash: installedSelection.cardManifestHash,
      selectedComponentIds: installedSelection.selectedComponentIds,
    });
    const managedName = `DaoYuan Workshop · ${installationId}`;
    expect(harness.adapter.state.worldbooks.find(
      ({ name }) => name === managedName,
    )?.entries).toHaveLength(2);
    expect(decodeWorkshopTavernSnapshotBytes(result.snapshotBytes))
      .toMatchObject({
        installation: { packages: [] },
        componentSelection: {
          coreVersion: installedSelection.coreVersion,
          selectedComponentIds: installedSelection.selectedComponentIds,
        },
      });
  });

  it('removes only selected packages and preserves retained physical inventory', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    const firstPlan = plan(initialSnapshot.snapshotId);
    const firstPackage = firstPlan.target.packages[0]!;
    const secondPackageId = 'mod:publisher.second';
    const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
    const secondRelease = {
      packageId: secondPackageId,
      version: '1.0.0',
      artifact: {
        sha256: '9'.repeat(64),
        byteLength: 4,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      releaseDocumentSha256: '8'.repeat(64),
    } as const;
    const twoPackagePlan = currentPlan({
      ...firstPlan,
      evidence: [...firstPlan.evidence, secondRelease],
      target: {
        ...firstPlan.target,
        packages: [{
          ...firstPackage,
          entries: [...firstPackage.entries, {
            entryId: managedRegexEntryIds[0],
            kind: 'regex',
            enabled: true,
            body: { mode: 'restore-signed' },
          }],
        }, {
          release: planRelease(secondRelease),
          installationOwnership: 'manual',
          entries: [{
            entryId: secondEntryId,
            kind: 'worldbook',
            enabled: false,
            body: { mode: 'restore-signed' },
          }, {
            entryId: managedRegexEntryIds[1],
            kind: 'regex',
            enabled: false,
            body: { mode: 'restore-signed' },
          }],
        }],
      },
    });
    registerSignedEntry(firstPackage.release, managedRegexEntryIds[0], {
      entryId: managedRegexEntryIds[0],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(0, '1.0.0'),
    });
    registerSignedEntry(planRelease(secondRelease), secondEntryId, {
      entryId: secondEntryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: {
        displayName: '保留世界书',
        images: [],
        worldbook: signedWorldbook(),
      },
    });
    registerSignedEntry(planRelease(secondRelease), managedRegexEntryIds[1], {
      entryId: managedRegexEntryIds[1],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(1, '1.0.0'),
    });
    await apply(
      harness,
      twoPackagePlan,
      'action_apply_partial_removal_install_01',
      [{
        ...artifactTransfer(firstPlan),
        release: clone(firstPlan.evidence[0]!),
      }, {
        release: secondRelease,
        releaseDocumentBytes: new Uint8Array([1, 2, 3]),
        artifactBytes: new Uint8Array([4, 5, 6, 7]),
      }],
    );
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const retainedUid = (await capture(harness)).worldbookEntries.find(
      ({ managed }) => managed?.packageId === secondPackageId,
    )!.entry.uid;
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => (
        worldbook.name === managedName
          ? {
              ...worldbook,
              entries: worldbook.entries.map((candidate) => (
                candidate.uid === retainedUid
                  ? { ...candidate, content: 'retained local Worldbook body' }
                  : candidate
              )),
            }
          : worldbook
      )),
      regexes: harness.adapter.state.regexes.map((regex) => (
        regex.id === managedRegexIds[1]
          ? { ...regex, replaceString: 'retained local Regex body' }
          : regex
      )),
    };
    const retainedBefore = structuredClone(harness.adapter.state.worldbooks
      .find(({ name }) => name === managedName)?.entries
      .find(({ uid }) => uid === retainedUid));
    if (retainedBefore === undefined) {
      throw new TypeError('Expected retained package entry');
    }
    const retainedRegexBefore = structuredClone(harness.adapter.state.regexes
      .find(({ id }) => id === managedRegexIds[1]));
    if (retainedRegexBefore === undefined) {
      throw new TypeError('Expected retained package Regex');
    }

    const removalSnapshot = await capture(harness);
    await apply(harness, removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
      {
        trustDomain: 'preview',
        generation: '2',
        indexSha256: 'd'.repeat(64),
      },
    ), 'action_apply_partial_removal_01', []);

    expect(managedLedger(harness.adapter).packages).toEqual([
      expect.objectContaining({
        packageId: secondPackageId,
        entries: [
          expect.objectContaining({ entryId: secondEntryId }),
          expect.objectContaining({ entryId: managedRegexEntryIds[1] }),
        ],
      }),
    ]);
    expect(harness.adapter.state.worldbooks
      .find(({ name }) => name === managedName)?.entries
      .find(({ uid }) => uid === retainedUid))
      .toEqual(retainedBefore);
    expect(harness.adapter.state.regexes.find(
      ({ id }) => id === managedRegexIds[0],
    )).toBeUndefined();
    expect(harness.adapter.state.regexes.find(
      ({ id }) => id === managedRegexIds[1],
    )).toEqual(retainedRegexBefore);
  });

  it.each(['partial', 'reordered'] as const)(
    'rejects a zero-evidence target with a %s captured ledger inventory',
    async (shape) => {
        const harness = createHarness();
      const initialSnapshot = await capture(harness);
      const firstPlan = plan(initialSnapshot.snapshotId);
      const firstPackage = firstPlan.target.packages[0]!;
      registerSignedEntry(firstPackage.release, managedRegexEntryIds[0], {
        entryId: managedRegexEntryIds[0],
        kind: 'regex',
        defaultEnabled: true,
        content: signedRegex(0, '1.0.0'),
      });
      await apply(harness, currentPlan({
        ...firstPlan,
        target: {
          ...firstPlan.target,
          packages: [{
            ...firstPackage,
            entries: [...firstPackage.entries, {
              entryId: managedRegexEntryIds[0],
              kind: 'regex',
              enabled: true,
              body: { mode: 'restore-signed' },
            }],
          }],
        },
      }), `action_apply_zero_evidence_${shape}_install_01`, [{
        ...artifactTransfer(firstPlan),
        release: clone(firstPlan.evidence[0]!),
      }]);
      const installedLedger = managedLedger(harness.adapter);
      expect(installedLedger.packages[0]?.entries).toHaveLength(2);

      const preserveSnapshot = await capture(harness);
      const preserveAll = removalPlan(preserveSnapshot.snapshotId, []);
      const retained = preserveAll.target.packages[0]!;
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: `action_prepare_zero_evidence_${shape}_01`,
        plan: {
          ...preserveAll,
          target: {
            ...preserveAll.target,
            packages: [{
              ...retained,
              entries: shape === 'partial'
                ? retained.entries.slice(0, 1)
                : [...retained.entries].reverse(),
            }],
          },
        },
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [],
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
      });
      expect(managedLedger(harness.adapter)).toEqual(installedLedger);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it('rejects a source plan that omits a present physical ledger entry', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_removal_scope_install_01',
    );
    const removalSnapshot = await capture(harness);

    const completeRemoval = removalPlan(
      removalSnapshot.snapshotId,
      [packageId],
    );
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_removal_scope_01',
      plan: {
        ...completeRemoval,
        source: { ...completeRemoval.source, packages: [] },
      },
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
      },
    });
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('applies while a copy of an installed entry sits in the user\'s own Worldbook', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_copied_entry_install_01');
    const managedBook = harness.adapter.state.worldbooks[0]!;
    const installed = managedBook.entries.find((candidate) => (
      inspectWorkshopTavernEntryIdentity(candidate).status === 'valid'
    ))!;
    // SillyTavern's entry copy keeps every field, the identity metadata included.
    const copy = { ...clone(installed), uid: 900 };
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'User Primary' },
      worldbooks: [...harness.adapter.state.worldbooks, { name: 'User Primary', entries: [copy] }],
    };
    const snapshot = await capture(harness);

    await apply(harness, removalPlan(snapshot.snapshotId, []), 'action_apply_copied_entry_preserve_01');

    expect(harness.adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([copy]);
    expect(managedLedger(harness.adapter).packages.map((pkg) => pkg.packageId)).toEqual([packageId]);
  });

  it('rejects restoring an installed entry the user moved into their own Worldbook', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_moved_entry_install_01');
    const managedBook = harness.adapter.state.worldbooks[0]!;
    const installed = managedBook.entries.find((candidate) => (
      inspectWorkshopTavernEntryIdentity(candidate).status === 'valid'
    ))!;
    // SillyTavern's entry move keeps every field and removes the original.
    const moved = { ...clone(installed), uid: 900 };
    harness.adapter.state = {
      ...harness.adapter.state,
      bindings: { ...harness.adapter.state.bindings, primary: 'User Primary' },
      worldbooks: [
        { ...managedBook, entries: managedBook.entries.filter((candidate) => candidate !== installed) },
        ...harness.adapter.state.worldbooks.slice(1),
        { name: 'User Primary', entries: [moved] },
      ],
    };
    const before = clone(harness.adapter.state);
    const snapshot = await capture(harness);
    const restorePlan = plan(snapshot.snapshotId);
    harness.adapter.calls.length = 0;
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_moved_entry_01',
      plan: restorePlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(restorePlan)],
    });

    // Restoring it would leave two active copies, so nothing is prepared or written.
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
        packageId,
        entryId,
      },
    });
    expect(harness.adapter.calls).toEqual([]);
    expect(harness.adapter.state).toEqual(before);

    // Removing the package creates no copy, so the moved entry stays the user's.
    const removed = await capture(harness);
    await apply(harness, removalPlan(removed.snapshotId, [packageId]), 'action_apply_moved_entry_remove_01');
    expect(harness.adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([moved]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('names the package entry of an unclaimed marker outside the managed Worldbook', async () => {
    const adapter = new FakeAdapter();
    // A marker the shared reader accepts but no signed release writes (lowercase namespace).
    const marker = `[mod][Example][1.0.0][${packageId}#0123456789abcdef][entry_copied]`;
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: marker }] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_unclaimed_marker_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'worldbook',
        reason: 'source-marker-worldbook-uncovered',
        packageId,
        entryId: 'entry_copied',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('writes verified Registry and release authority during a preserve apply', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_verified_authority_initial_01',
    );

    const preserveSnapshot = await capture(harness);
    const verifiedRegistryIdentity = {
      trustDomain: 'preview' as const,
      generation: '7',
      indexSha256: '2'.repeat(64),
    };
    const preservePlan = currentPlan({
      ...plan(preserveSnapshot.snapshotId, {
        bodyMode: 'preserve-current',
      }),
      registry: verifiedRegistryIdentity,
    });
    harness.verify.mockResolvedValueOnce({
      registry: {
        identity: verifiedRegistryIdentity,
        validFromEpochMilliseconds: registryValidFromEpochMilliseconds,
        expiresAtEpochMilliseconds: registryExpiresAtEpochMilliseconds,
        releases: [],
      },
      materials: [],
    });

    await apply(
      harness,
      preservePlan,
      'action_apply_verified_authority_preserve_01',
      [],
    );

    expect(managedLedger(harness.adapter)).toMatchObject({
      registry: verifiedRegistryIdentity,
      packages: [{
        packageId,
        version: '1.0.0',
        artifactSha256,
        releaseDocumentSha256,
      }],
    });
  });

  it('identifies ordinary entries that a managed Worldbook save cannot preserve', async () => {
    const harness = createHarness();
    const baseline = await capture(harness);
    await apply(harness, plan(baseline.snapshotId), 'action_install_before_extra_entry');
    const [book] = harness.adapter.state.worldbooks;
    const personalRule = { ...entry(), uid: 103, name: 'Personal rule', content: 'Private body' };
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: [{ ...book!, entries: [...book!.entries, personalRule] }],
    };
    const captured = await capture(harness);
    expect(captured.diagnostics).toContainEqual({
      code: 'installation-drift',
      unmanagedWorldbookEntries: { entries: [{ uid: 103, name: 'Personal rule' }], omittedCount: 0 },
    });
    const before = clone(harness.adapter.state.worldbooks);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_unmanaged_worldbook_entry',
      plan: plan(captured.snapshotId, { bodyMode: 'preserve-current' }),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'plan-validation', field: 'plan' },
    });
    expect(harness.adapter.state.worldbooks).toEqual(before);
  });

  it('preserves a locally edited managed Worldbook body during a normal apply', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_preserve_worldbook_install_01',
    );
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, content: 'locally edited Worldbook body' }
            : candidate
        )),
      })),
    };

    const editedSnapshot = await capture(harness);
    await apply(
      harness,
      plan(editedSnapshot.snapshotId, {
        enabled: false,
        bodyMode: 'preserve-current',
      }),
      'action_apply_preserve_worldbook_normal_01',
      [],
    );

    const managedEntry = harness.adapter.state.worldbooks
      .flatMap(({ entries }) => entries)
      .find((candidate) => candidate.name.startsWith('[MOD]'));
    expect(managedEntry).toMatchObject({
      content: 'locally edited Worldbook body',
      enabled: false,
    });
  });

  it('preserves a locally edited managed Regex unless signed restore is explicit', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_preserve_regex_install_01',
    );
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: harness.adapter.state.regexes.map((regex) => ({
        ...regex,
        replaceString: 'locally edited Regex body',
      })),
    };

    const editedSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(editedSnapshot.snapshotId, [0], {
        enabled: false,
        bodyMode: 'preserve-current',
      }),
      'action_apply_preserve_regex_normal_01',
      [],
    );
    expect(harness.adapter.state.regexes[0]).toMatchObject({
      id: managedRegexIds[0],
      enabled: false,
      replaceString: 'locally edited Regex body',
    });
    expect(harness.adapter.regexMutations.at(-1)?.updates).toEqual([
      expect.objectContaining({ kind: 'enabled', enabled: false }),
    ]);

    const restoreSnapshot = await capture(harness);
    const restorePlan = managedRegexPlan(restoreSnapshot.snapshotId, [0]);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_restore_regex_missing_artifact_01',
      plan: restorePlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });

    await apply(
      harness,
      restorePlan,
      'action_apply_restore_regex_signed_01',
      [artifactTransfer(restorePlan)],
    );
    expect(harness.adapter.state.regexes[0]).toMatchObject({
      id: managedRegexIds[0],
      enabled: true,
      replaceString: 'managed-1.0.0-0',
    });
    expect(harness.adapter.regexMutations.at(-1)?.updates).toEqual([
      expect.objectContaining({
        kind: 'content',
        preserveUnknownFields: false,
      }),
    ]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each(['constant', 'vectorized'] as const)(
    'preserves a %s body whose secondary keys the Helper save cannot keep',
    async (type) => {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), `action_install_${type}_secondary_01`);
      const withLocalBody = (keys: readonly string[]) => {
        harness.adapter.state = {
          ...harness.adapter.state,
          worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
            ...worldbook,
            entries: worldbook.entries.map((candidate) => (
              candidate.name.startsWith('[MOD]')
                ? {
                    ...candidate,
                    strategy: {
                      ...candidate.strategy,
                      type,
                      keysSecondary: { ...candidate.strategy.keysSecondary, keys: [...keys] },
                    },
                  }
                : candidate
            )),
          })),
        };
      };
      // A raw entry still marked selective is observed with its secondary keys.
      withLocalBody(['secondary']);
      const snapshot = await capture(harness);
      // The Helper writer stores selective=false for this strategy, so the
      // persisted projection observes no secondary keys after the write.
      const replaceWorldbook = harness.adapter.replaceWorldbook.bind(harness.adapter);
      harness.adapter.replaceWorldbook = async (name, expected, entries) => replaceWorldbook(
        name,
        expected,
        entries.map((candidate) => (
          candidate.strategy.type === 'selective'
            ? candidate
            : {
                ...candidate,
                strategy: {
                  ...candidate.strategy,
                  keysSecondary: { ...candidate.strategy.keysSecondary, keys: [] },
                },
              }
        )),
      );

      await apply(
        harness,
        plan(snapshot.snapshotId, { bodyMode: 'preserve-current' }),
        `action_preserve_${type}_secondary_01`,
        [],
      );

      expect(harness.adapter.state.worldbooks.flatMap((worldbook) => worldbook.entries))
        .toContainEqual(expect.objectContaining({
          strategy: expect.objectContaining({
            type,
            keysSecondary: expect.objectContaining({ keys: [] }),
          }),
        }));
    },
  );

  it('reads persistence for previews after an apply finds the session view stale', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(harness, plan(initialSnapshot.snapshotId), 'action_apply_freshness_install_01');
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId, { bodyMode: 'preserve-current' }), []);
    // Previews and runtime refreshes read the session; apply preflight and final readback are durable.
    expect(harness.adapter.readFreshness).toEqual(['session', 'durable', 'durable', 'session']);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]') ? { ...candidate, content: 'changed in persistence' } : candidate
        )),
      })),
    };
    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_freshness_stale_01',
      previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale' });

    harness.adapter.readFreshness.length = 0;
    await capture(harness);
    expect(harness.adapter.readFreshness).toEqual(['durable']);
  });

  it('rejects a managed body change after preparation before the first write', async () => {
    const harness = createHarness();
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      plan(initialSnapshot.snapshotId),
      'action_apply_preserve_stale_install_01',
    );
    harness.adapter.calls.length = 0;
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId, {
      bodyMode: 'preserve-current',
    });
    const prepared = await prepare(harness, selectedPlan, []);
    harness.adapter.state = {
      ...harness.adapter.state,
      worldbooks: harness.adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? { ...candidate, content: 'changed after prepare' }
            : candidate
        )),
      })),
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_preserve_stale_body_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

  it.each(['hash', 'core', 'ids'] as const)('compares source component identity independently of hash (%s)', async (change) => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-component-identity');
    const captured = await capture(harness);
    const next = characterPlan(captured.snapshotId, '林雪', 'preserve-current');
    if (!next.source.componentSelection) throw new Error('Expected source selection');
    const source = { ...next.source.componentSelection,
      ...(change === 'hash' ? { cardManifestHash: `sha256:${'9'.repeat(64)}` }
        : change === 'core' ? { coreVersion: '5.4.0' } : { selectedComponentIds: ['daoyuan.other'] }),
    };
    const changed = { ...next, source: { ...next.source, componentSelection: source } };
    if (change === 'hash') {
      await expect(apply(harness, changed, 'apply-component-hash-metadata')).resolves.toMatchObject({ type: 'result' });
    } else {
      await expect(prepare(harness, changed)).rejects.toThrow('Expected prepared');
    }
    if (change !== 'hash') {
      expect(reportedOperations()).toContain('apply preparation');
    } else expect(failureReports).toEqual([]);
  });

  it('recovers old hash-only damage and writes the current target metadata on successful apply', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-before-hash-damage');
    const installed = managedComponentSelection(harness.adapter);
    harness.adapter.state = { ...harness.adapter.state, worldbooks: harness.adapter.state.worldbooks.map((book) => ({
      ...book, entries: book.entries.map((entry) => entry.name !== WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? entry : {
        ...entry, extra: { ...entry.extra, [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: {
          schemaVersion: 1, data: { ...installed, cardManifestHash: 'invalid' },
        } },
      }),
    })) };
    const captured = await capture(harness);
    expect(captured.diagnostics).not.toContainEqual({ code: 'component-selection-invalid' });
    expect(captured.componentSelection).toMatchObject({ coreVersion: installed.coreVersion, selectedComponentIds: installed.selectedComponentIds });
    const next = characterPlan(captured.snapshotId, '林雪', 'preserve-current');
    await apply(harness, next, 'apply-after-hash-damage');
    expect(managedComponentSelection(harness.adapter)).toMatchObject(next.target.componentSelection!);
    expect(managedComponentSelection(harness.adapter).revision).toBe(installed.revision + 1);
  });

  it('reloads character eligibility after a legacy install, an opt-out upgrade and a downgrade', async () => {
    const harness = createHarness();
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-legacy-character');
    const reload = async () => (await readWorkshopTavernRuntimeContent(harness.adapter)).entities;
    const [legacy] = await reload();
    expect(legacy).toMatchObject({ entryId, kind: 'character' });
    expect(legacy).not.toHaveProperty('injection');

    const installed = await capture(harness);
    const upgrade = plan(installed.snapshotId, {
      entryKind: 'character', version: '2.0.0',
      sha256: upgradedArtifactSha256, documentSha256: upgradedReleaseDocumentSha256,
    });
    const target = upgrade.target.packages[0]!;
    target.contentVersion = 3;
    const injection = { beautyRankings: false };
    registerSignedEntry(target.release, entryId, {
      entryId, kind: 'character', defaultEnabled: true,
      content: { displayName: '林雪', worldbook: signedWorldbook(), images: [], injection },
    });
    await apply(harness, upgrade, 'upgrade-character-pools', [artifactTransfer(upgrade)]);
    expect(await reload()).toMatchObject([{ uid: legacy!.uid, version: '2.0.0', injection }]);
    const ledger = harness.adapter.state.worldbooks.flatMap((book) => book.entries)
      .find((entry) => entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
    expect(ledger?.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({ schemaVersion: 4 });

    const updated = await capture(harness);
    const downgrade = characterPlan(updated.snapshotId);
    await apply(harness, downgrade, 'restore-legacy-character', [artifactTransfer(downgrade)]);
    expect(await reload()).toEqual([legacy]);
  });

  it.each(['invalid', 'future', 'different-revision'] as const)('keeps installed entities readable with %s component preferences', async (condition) => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    await apply(harness, characterPlan(snapshot.snapshotId), 'action_install_before_selection_damage');
    const entities = await readWorkshopTavernRuntimeContent(adapter);
    expect(entities.entities).toMatchObject([{ entryId, images: [{ url: imageUrl }] }]);
    adapter.state = { ...adapter.state, worldbooks: adapter.state.worldbooks.map((book) => ({
      ...book, entries: book.entries.map((entry) => entry.name !== WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? entry : {
        ...entry, extra: { ...entry.extra, [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: {
          schemaVersion: condition === 'future' ? 999 : 1,
          data: condition === 'invalid' ? { selectedComponentIds: 'invalid' } : {
            kind: 'component-selection', installationId, revision: 999, planHash: 'a'.repeat(64),
            coreVersion: '5.3.0', cardManifestHash: `sha256:${'b'.repeat(64)}`, selectedComponentIds: [],
          },
        } },
      }),
    })) };
    expect(await readWorkshopTavernRuntimeContent(adapter)).toEqual(entities);
    const captured = await capture(harness);
    if (condition === 'different-revision') {
      expect(captured.diagnostics).toContainEqual({ code: 'component-selection-reset' });
      expect(captured.componentSelection).toBeNull();
      await apply(harness, characterPlan(captured.snapshotId, '林雪', 'preserve-current'), 'action_apply_reset_component_preferences', []);
      expect(managedComponentSelection(adapter)).toMatchObject({
        revision: managedLedger(adapter).revision,
        planHash: managedLedger(adapter).planHash,
      });
    } else {
      expect(captured.diagnostics).toContainEqual({ code: 'component-selection-invalid' });
      await expect(prepare(harness, characterPlan(captured.snapshotId))).rejects.toThrow('Expected prepared');
      expect(reportedOperations()).toContain('apply preparation');
    }
  });

  it.each(['renamed', 'missing', 'unreadable'] as const)('keeps verified character images available when package Regex is %s', async (condition) => {
    const harness = createHarness();
    const initial = await capture(harness);
    const characters = characterPlan(initial.snapshotId);
    const regexes = managedRegexPlan(initial.snapshotId, [0]);
    const mixed = currentPlan({ ...characters,
      target: { ...characters.target, packages: [{ ...characters.target.packages[0]!,
        entries: [...characters.target.packages[0]!.entries, ...regexes.target.packages[0]!.entries],
      }] },
    });
    await apply(harness, mixed, 'install-character-and-regex');
    const expected = await readWorkshopTavernRuntimeContent(harness.adapter);
    expect(expected.entities).toMatchObject([{ entryId, images: [{ url: imageUrl }] }]);
    if (condition === 'unreadable') {
      harness.adapter.readCharacterRegexes = async () => { throw new Error('Regex unavailable'); };
    } else {
      harness.adapter.state = { ...harness.adapter.state,
        regexes: condition === 'missing' ? [] : harness.adapter.state.regexes.map(regex => ({ ...regex, scriptName: 'My readable filter' })),
      };
    }
    expect(await readWorkshopTavernRuntimeContent(harness.adapter)).toEqual(expected);
    if (condition === 'renamed') {
      const updated = await capture(harness);
      expect(updated.diagnostics).toEqual([]);
      expect(updated.regexes[0]?.managed).toMatchObject({ packageId, entryId: managedRegexEntryIds[0] });
      const retained = characterPlan(updated.snapshotId, '林雪', 'preserve-current');
      const retainedRegex = managedRegexPlan(updated.snapshotId, [0], { bodyMode: 'preserve-current', enabled: false });
      const next = { ...retained, target: { ...retained.target, packages: [{ ...retained.target.packages[0]!,
        entries: [...retained.target.packages[0]!.entries, ...retainedRegex.target.packages[0]!.entries],
      }] } };
      await apply(harness, next, 'preserve-renamed-package-regex', []);
      expect(harness.adapter.state.regexes[0]).toMatchObject({ scriptName: 'My readable filter', enabled: false });
      expect(await readWorkshopTavernRuntimeContent(harness.adapter)).toEqual(expected);
      const removal = await capture(harness);
      await apply(harness, removalPlan(removal.snapshotId, [packageId]), 'remove-renamed-package-regex', []);
      expect(harness.adapter.state.regexes).toEqual([]);
    }
  });

  it('reads builtin candidates from enabled primary entries and follows managed character switches', async () => {
    const adapter = new FakeAdapter();
    const builtin = { ...entry(), uid: 42, name: '可编辑标题', strategy: { ...entry().strategy, keys: ['自定义关键词'] } };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'Primary', additional: ['Other'] },
      worldbooks: [
        { name: 'Primary', entries: [builtin, { ...builtin, uid: 43, enabled: false }] },
        { name: 'Other', entries: [{ ...builtin, strategy: { ...builtin.strategy, keys: ['无关角色'] } }] },
      ],
    };
    const primaryOnly = await readWorkshopTavernRuntimeContent(adapter);
    expect(primaryOnly).toMatchObject({
      entities: [], enabledBuiltinEntryUids: [42], worldbookNames: ['Primary'],
    });
    // The authored keys stay available when they differ from the title.
    expect(primaryOnly.builtinPrimaryKeys.get(42)).toEqual(['自定义关键词']);

    const harness = createHarness(adapter);
    const initial = await capture(harness);
    await apply(harness, characterPlan(initial.snapshotId), 'install-before-manual-switch');
    const installed = await readWorkshopTavernRuntimeContent(adapter);
    expect(installed.entities).toMatchObject([{ entryId, kind: 'character' }]);
    const projected = projectWorkshopTavernRuntimeContent(harness.runtimeRefreshes.at(-1)!);
    expect(projected).toEqual(installed);
    expect(projected.enabledBuiltinEntryUids).toEqual([42]);
    expect(projected.builtinPrimaryKeys.get(42)).toEqual(['自定义关键词']);
    for (const enabled of [false, true]) {
      adapter.state = { ...adapter.state, worldbooks: adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((candidate) => (
          (book.name === 'Primary' && candidate.uid === builtin.uid) || candidate.name.startsWith('[MOD]')
            ? { ...candidate, enabled } : candidate
        )),
      })) };
      const current = await readWorkshopTavernRuntimeContent(adapter);
      expect(current.enabledBuiltinEntryUids).toEqual(enabled ? [42] : []);
      expect(current.entities).toEqual(enabled ? installed.entities : []);
    }
  });

  it('reads enabled entity images only from valid current ownership', async () => {
    await expect(readWorkshopTavernRuntimeContent(new FakeAdapter()))
      .resolves.toMatchObject({ entities: [] });

    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = characterPlan(snapshot.snapshotId);
    await apply(harness, selectedPlan, 'action_apply_character_01');
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map((worldbook) => ({
        ...worldbook,
        entries: worldbook.entries.map((candidate) => (
          candidate.name.startsWith('[MOD]')
            ? {
                ...candidate,
                strategy: {
                  ...candidate.strategy,
                  keys: ['林雪', '雪女'],
                  keysSecondary: {
                    ...candidate.strategy.keysSecondary,
                    keys: ['不应公开的次要 key'],
                  },
                },
              }
            : candidate
        )),
      })),
      regexes: [{
        ...builtinRegex(9, 'locally edited'),
        id: 'LEGACY-IMPORTED-ID',
        substituteRegex: 2,
      }],
    };

    expect((await readWorkshopTavernRuntimeContent(adapter)).entities)
      .toEqual([{
        packageId,
        packageDisplayName: 'Example',
        version: '1.0.0',
        entryId,
        kind: 'character',
        displayName: '林雪',
        primaryKeys: ['林雪', '雪女'],
        worldbookName: `DaoYuan Workshop · ${installationId}`,
        uid: 0,
        images: [{ url: imageUrl, theme: 'default', tags: [] }],
      }]);

    const unchangedSnapshot = await capture(harness);
    await expect(prepare(
      harness,
      characterPlan(unchangedSnapshot.snapshotId, '林雪', 'preserve-current'),
      [],
    )).resolves.toMatchObject({ type: 'prepared' });
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_tampered_01',
      plan: characterPlan(unchangedSnapshot.snapshotId, '伪造姓名'),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });

    const managed = adapter.state.worldbooks[0];
    const ledgerEntryIndex = managed.entries.findIndex(
      ({ name }) => name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
    );
    const ledger = managedLedger(adapter);
    const oldLedgerShape = {
      ...ledger,
      packages: ledger.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => {
          if (entry.kind !== 'character') return entry;
          return {
            entryId: entry.entryId,
            kind: entry.kind,
            displayName: entry.displayName,
          };
        }),
      })),
    };
    adapter.state = {
      ...adapter.state,
      worldbooks: [{
        ...managed,
        entries: managed.entries.map((candidate, index) => (
          index === ledgerEntryIndex
            ? {
                ...candidate,
                extra: {
                  [WORKSHOP_TAVERN_EXTRA_KEY]: {
                    schemaVersion: 1,
                    data: oldLedgerShape,
                  },
                },
              }
            : candidate
        )),
      }],
    };

    await expect(readWorkshopTavernRuntimeContent(adapter)).rejects
      .toBeInstanceOf(WorkshopTavernRuntimeEntitiesInvalidError);
    const oldLedgerSnapshot = await capture(harness);
    const reverifiedPlan = characterPlan(oldLedgerSnapshot.snapshotId);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_old_ledger_01',
      plan: reverifiedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each(['scanOwnership', 'readWorldbook'] as const)('cancels the owned runtime-content request during %s', async (operation) => {
    const cancellation = new AbortController();
    const scope = new AbortController();
    const started = deferred();
    const adapter = new FakeAdapter();
    adapter.state = { ...adapter.state,
      bindings: { primary: 'Primary', additional: [] },
      worldbooks: [{ name: 'Primary', entries: [] }],
    };
    adapter.close = () => scope.abort();
    adapter[operation] = () => {
      started.resolve();
      return new Promise<never>((_resolve, reject) => {
        scope.signal.addEventListener('abort', () => {
          reject(new TypeError('scope closed'));
        }, { once: true });
      });
    };

    const read = readWorkshopTavernRuntimeContent(adapter, cancellation.signal);
    await started.promise;
    cancellation.abort();

    await expect(read).rejects.toThrow();
    expect(scope.signal.aborted).toBe(true);
  });

  it.each(['ownership', 'primary'] as const)('stops after a cancelled legacy %s read settles late', async (stage) => {
    const harness = createHarness();
    const { adapter } = harness;
    adapter.state = { ...adapter.state,
      bindings: { primary: 'Primary', additional: [] },
      worldbooks: [{ name: 'Primary', entries: [] }],
    };
    const snapshot = await capture(harness);
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-before-runtime-cancellation');
    const scan = await adapter.scanOwnership();
    const primary = await adapter.readWorldbook('Primary');
    const readWorldbook = adapter.readWorldbook.bind(adapter);
    const release = deferred();
    const started = deferred();
    const pendingScan = release.promise.then(() => scan);
    const pendingPrimary = release.promise.then(() => primary);
    const requests: string[] = [];
    // FakeAdapter.close is a no-op, as with a bridge that cannot cancel host reads.
    adapter.scanOwnership = () => {
      requests.push('ownership');
      if (stage !== 'ownership') return Promise.resolve(scan);
      started.resolve();
      return pendingScan;
    };
    adapter.readWorldbook = (name) => {
      requests.push(name);
      if (stage !== 'primary' || name !== 'Primary') return readWorldbook(name);
      started.resolve();
      return pendingPrimary;
    };
    const cancellation = new AbortController();
    const read = readWorkshopTavernRuntimeContent(adapter, cancellation.signal);
    await started.promise;
    cancellation.abort();
    await expect(read).rejects.toThrow();

    // The old call can still finish; cancellation must prevent the next content read.
    release.resolve();
    await Promise.all([pendingScan, pendingPrimary]);
    expect(requests).toEqual(stage === 'ownership' ? ['ownership'] : ['ownership', 'Primary']);
  });

  it('does not start host reads for an already-cancelled runtime-content read', async () => {
    const adapter = new FakeAdapter();
    const cancellation = new AbortController();
    cancellation.abort();

    await expect(readWorkshopTavernRuntimeContent(adapter, cancellation.signal))
      .rejects.toThrow();
    expect(adapter.scanCount).toBe(0);
  });

  it('changes an exact primary switch while preserving multiline title annotations and uncontrolled content', async () => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore\nLocal annotation\nAnother annotation line',
      content: 'private primary content',
      extra: { anotherExtension: { preserve: true } },
    };
    const uncontrolledRegex: WorkshopTavernObservedRegexV1 = {
      id: uncontrolledRegexId,
      scriptName: 'User-owned Regex',
      enabled: true,
      findRegex: '/before/gu',
      replaceString: 'after',
      trimStrings: [],
      source: {
        userInput: false,
        aiOutput: true,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: {
        display: true,
        prompt: false,
      },
      runOnEdit: false,
      substituteRegex: 2,
      minDepth: null,
      maxDepth: null,
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: ['Other Addon'] },
      worldbooks: [{
        name: 'User Primary',
        entries: [primaryEntry],
      }, {
        name: 'Other Addon',
        entries: [{
          ...entry(),
          uid: 77,
          name: 'Other addon content',
          content: 'must remain untouched',
        }],
      }],
      regexes: [uncontrolledRegex],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries[0]?.entry).not.toHaveProperty('extra');
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId),
      [{
        sourceId: snapshot.worldbookEntries[0].sourceId,
        enabled: false,
      }],
    );

    await apply(
      harness,
      selectedPlan,
      'action_apply_primary_01',
    );

    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'User Primary',
    )?.entries).toEqual([{ ...primaryEntry, enabled: false }]);
    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'Other Addon',
    )?.entries).toEqual([{
      ...entry(),
      uid: 77,
      name: 'Other addon content',
      content: 'must remain untouched',
    }]);
    expect(adapter.state.regexes).toEqual([uncontrolledRegex]);
    expect(adapter.calls).not.toContain('regex');
  });

  it('captures and applies a primary Worldbook whose titles carry long extension metadata', async () => {
    const adapter = new FakeAdapter();
    const titled = (title: string, length: number) => {
      const prefix = `${title}<!--ACU_SKILL_META_START{"note":"`;
      const suffix = '"}ACU_SKILL_META_END-->';
      return `${prefix}${'注'.repeat(length - prefix.length - suffix.length)}${suffix}`;
    };
    const longEntry = { ...entry(), uid: 261, name: titled('人物详情：辟易川', 1_945) };
    const otherEntry = { ...entry(), uid: 234, name: titled('半步超脱', 1_746) };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [longEntry, otherEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    expect(snapshot.worldbookEntries.map(({ entry: captured }) => captured.name))
      .toEqual([longEntry.name, otherEntry.name]);

    await apply(
      harness,
      withPrimarySwitches(plan(snapshot.snapshotId), [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }]),
      'action_apply_long_primary_title_01',
    );

    expect(adapter.state.worldbooks.find(
      (worldbook) => worldbook.name === 'User Primary',
    )?.entries).toEqual([{ ...longEntry, enabled: false }, otherEntry]);
  });

  it('keeps primary title annotations edited after preparation while applying the switch', async () => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore\nLocal annotation\nAnother annotation line',
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [primaryEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    const changedEntry = {
      ...primaryEntry,
      name: 'User-owned primary lore\nUpdated annotation\nAnother annotation line',
    };
    adapter.state = {
      ...adapter.state,
      worldbooks: [{ name: 'User Primary', entries: [changedEntry] }],
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_primary_annotation_drift_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(adapter.state.worldbooks.find(({ name }) => name === 'User Primary')?.entries)
      .toEqual([{ ...changedEntry, enabled: false }]);
  });

  it('treats a primary Worldbook disappearing at the owner boundary as stale', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{
        name: 'User Primary',
        entries: [{ ...entry(), uid: 41, name: 'Local entry' }],
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.beforeWorldbookSwitch = () => {
      adapter.beforeWorldbookSwitch = null;
      adapter.state = { ...adapter.state, worldbooks: [] };
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_primary_owner_missing_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual(['worldbook-switch:User Primary']);
    expect(adapter.state.worldbooks).toEqual([]);
    expect(failureReports).toEqual([]);
  });

  it.each(['replace', 'enabled'] as const)('reports a legacy Worldbook %s owner read failure without claiming a partial apply', async (mutation) => {
    const adapter = new FakeAdapter();
    if (mutation === 'enabled') {
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: 'Local entry' }] }],
      };
    }
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = mutation === 'replace' ? plan(snapshot.snapshotId) : withPrimarySwitches(
      plan(snapshot.snapshotId, { installed: false }),
      [{ sourceId: snapshot.worldbookEntries[0]!.sourceId, enabled: false }],
    );
    const prepared = await prepare(harness, selectedPlan, mutation === 'replace' ? undefined : []);
    const original = new Error('Worldbook network disconnected');
    const write = vi.fn();
    const bridge = createWorkshopTavernOwnerBridge({
      document,
      fetch: async () => { throw original; },
      getCurrentCharacterId() {}, getCurrentCharacterName() {}, getCharWorldbookNames() {},
      setCurrentCharLorebooks() {}, eventOn() {}, eventRemoveListener() {},
      createOrReplaceWorldbook: write,
      SillyTavern: { getContext: () => ({
        getRequestHeaders: () => ({}), getOneCharacter() {}, selectCharacterById() {},
        reloadCurrentChat() {}, saveSettingsDebounced() {}, saveWorldInfo: write, reloadWorldInfoEditor() {},
      }) },
    } as unknown as Window);
    const owner = createSillyTavernWorkshopAdapter({ ...bridge, applyWorldbookWrites: undefined });
    adapter.replaceWorldbook = (...args) => owner.replaceWorldbook(...args);
    adapter.setWorldbookEntriesEnabled = (...args) => owner.setWorldbookEntriesEnabled(...args);
    const actionId = `action_worldbook_${mutation}_read_failure`;
    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId, previewId: prepared.previewId });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'write-failed', partial: false,
      diagnostic: { stage: 'apply-preflight', field: 'worldbook-entry', reason: 'host-request-failed' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      actionId,
      reason: 'host-request-failed',
      error: expect.objectContaining({
        submission: 'not-submitted',
        cause: expect.objectContaining({ cause: expect.objectContaining({ cause: original }) }),
      }),
      evidence: expect.objectContaining({ submission: 'not-submitted' }),
      diagnostics: expect.objectContaining({ partial: false }),
    }));
    expect(write).not.toHaveBeenCalled();
    expect(adapter.calls).toEqual([]);
  });

  it('changes one exact ordinary built-in Regex without touching its neighbors', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    const unrelated = builtinRegex(1, 'unrelated');
    adapter.state = { ...adapter.state, regexes: [unrelated, target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_ordinary_regex_01',
      [],
    );

    expect(result.sourceSnapshotId).toBe(snapshot.snapshotId);
    expect(result.snapshotId).not.toBe(snapshot.snapshotId);
    expect(decodeWorkshopTavernSnapshotBytes(result.snapshotBytes).snapshotId)
      .toBe(result.snapshotId);
    expect(adapter.state.regexes).toEqual([
      unrelated,
      { ...target, enabled: false },
    ]);
    expect(adapter.calls.filter((call) => call === 'regex')).toHaveLength(1);
  });

  it('rejects ordinary Regex drift after prepare before the first mutation', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.state = {
      ...adapter.state,
      regexes: [{ ...target, enabled: false }],
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_ordinary_drift_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
  });

  it('assigns one stable managed identity when a signed Regex ID is already local', async () => {
    const adapter = new FakeAdapter();
    const createRegexId = regexIdSource(remappedRegexId);
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(0, 'private-local-content'),
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
      }],
    };
    const harness = createHarness(adapter, { createRegexId });
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    await apply(
      harness,
      selectedPlan,
      'action_apply_managed_collision_01',
    );

    expect(adapter.state.regexes).toHaveLength(2);
    expect(adapter.state.regexes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
        replaceString: 'private-local-content',
      }),
      expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }),
    ]));
    expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
      kind: 'regex',
      regexId: remappedRegexId,
    });

    const reread = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(reread.snapshotId, [0]),
      'action_apply_managed_collision_again_01',
    );
    expect(adapter.state.regexes).toHaveLength(2);
    expect(adapter.state.regexes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
        replaceString: 'private-local-content',
      }),
      expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }),
    ]));
  });

  describe('interrupted managed Regex recovery', () => {
    const recoveryRegexId = '123e4567-e89b-42d3-a456-426614174098';
    const userCollision = {
      ...builtinRegex(0, 'private-local-content'),
      id: managedRegexIds[0],
      scriptName: 'User-owned collision',
    };

    async function installAfterCollision() {
      const adapter = new FakeAdapter();
      adapter.state = { ...adapter.state, regexes: [userCollision] };
      const createRegexId = regexIdSource(remappedRegexId);
      const installer = createHarness(adapter, { createRegexId });
      const snapshot = await capture(installer);
      await apply(
        installer,
        managedRegexPlan(snapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_install_01',
      );
      expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
        regexId: remappedRegexId,
      });
      return { adapter, createRegexId, installer };
    }

    async function applyUntilLedgerWrite(
      harness: ReturnType<typeof createHarness>,
      selectedPlan: WorkshopTavernApplyPlanV2,
      actionId: string,
    ) {
      const prepared = await prepare(harness, selectedPlan);
      harness.adapter.beforeWorldbookReplacement = () => {
        harness.adapter.beforeWorldbookReplacement = null;
        throw new Error('fixture managed Worldbook write failure');
      };
      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId,
        previewId: prepared.previewId,
      });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
      });
    }

    it('restores an interrupted Uninstall under the ledger Regex ID', async () => {
        const { adapter, createRegexId, installer } = await installAfterCollision();
      const uninstallSnapshot = await capture(installer);
      await applyUntilLedgerWrite(
        installer,
        removalPlan(uninstallSnapshot.snapshotId, [packageId]),
        'action_apply_interrupted_regex_uninstall_01',
      );
      expect(adapter.state.regexes.map(({ id }) => id)).toEqual([managedRegexIds[0]]);

      const recovering = createHarness(adapter, { createRegexId });
      const recoverySnapshot = await capture(recovering);
      expect(recoverySnapshot.diagnostics).toContainEqual({
        code: 'installation-recovery-required',
      });
      await applyUntilLedgerWrite(
        recovering,
        managedRegexPlan(recoverySnapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_restore_01',
      );
      expect(adapter.state.regexes).toContainEqual(expect.objectContaining({
        id: remappedRegexId,
        scriptName: managedRegexMarker(0),
      }));
      expect(managedLedger(adapter)).toMatchObject({
        revision: 1,
        packages: [{ entries: [{ regexId: remappedRegexId }] }],
      });

      const resumed = createHarness(adapter, { createRegexId });
      const resumedSnapshot = await capture(resumed);
      await apply(
        resumed,
        managedRegexPlan(resumedSnapshot.snapshotId, [0]),
        'action_apply_interrupted_regex_resume_01',
      );
      expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
        regexId: remappedRegexId,
      });
      const uninstalled = await capture(resumed);
      expect(uninstalled.diagnostics).not.toContainEqual({
        code: 'installation-recovery-required',
      });
      await apply(
        resumed,
        removalPlan(uninstalled.snapshotId, [packageId]),
        'action_apply_interrupted_regex_uninstall_02',
      );
      expect(adapter.state.regexes).toEqual([userCollision]);
      expect(reportedOperations()).toContain('prepared apply');
    });

    function divergeFromLedger(adapter: FakeAdapter) {
      // An earlier Controller restored the absent Regex under a fresh ID and
      // then failed before its Ledger write.
      adapter.state = {
        ...adapter.state,
        regexes: adapter.state.regexes.map((regex) => (
          regex.id === remappedRegexId ? { ...regex, id: recoveryRegexId } : regex
        )),
      };
    }

    it('records a Regex left under an unrecorded ID on signed restore', async () => {
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      expect(snapshot.diagnostics).toContainEqual({
        code: 'installation-recovery-required',
      });

      await apply(
        restarted,
        managedRegexPlan(snapshot.snapshotId, [0]),
        'action_apply_diverged_regex_restore_01',
      );

      expect(adapter.state.regexes).toEqual([
        userCollision,
        expect.objectContaining({
          id: recoveryRegexId,
          scriptName: managedRegexMarker(0),
        }),
      ]);
      expect(managedLedger(adapter)).toMatchObject({
        revision: 2,
        packages: [{ entries: [{ regexId: recoveryRegexId }] }],
      });
      expect((await capture(restarted)).diagnostics).not.toContainEqual({
        code: 'installation-recovery-required',
      });
    });

    function uninstallPlan(snapshotId: string, withEvidence: boolean) {
      const recovery = managedRegexPlan(snapshotId, [0]);
      return currentPlan({
        ...recovery,
        evidence: withEvidence ? recovery.evidence : [],
        target: { ...recovery.target, packages: [] },
      });
    }

    it('uninstalls a signed Regex left under an unrecorded ID', async () => {
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);

      await apply(
        restarted,
        uninstallPlan(snapshot.snapshotId, true),
        'action_apply_diverged_regex_uninstall_01',
      );

      expect(adapter.state.regexes).toEqual([userCollision]);
      expect(managedLedger(adapter).packages).toEqual([]);
    });

    it.each(['uninstall-without-evidence', 'edited-stand-in'] as const)(
      'does not adopt an unrecorded Regex for %s',
      async (variant) => {
            const { adapter, createRegexId } = await installAfterCollision();
        divergeFromLedger(adapter);
        if (variant === 'edited-stand-in') {
          adapter.state = {
            ...adapter.state,
            regexes: adapter.state.regexes.map((regex) => (
              regex.id === recoveryRegexId
                ? { ...regex, replaceString: 'edited after the split' }
                : regex
            )),
          };
        }
        const restarted = createHarness(adapter, { createRegexId });
        const snapshot = await capture(restarted);
        expect(snapshot.diagnostics).toContainEqual({
          code: 'installation-recovery-required',
        });
        const mutationCount = adapter.regexMutations.length;

        await expect(prepare(
          restarted,
          variant === 'uninstall-without-evidence'
            ? uninstallPlan(snapshot.snapshotId, false)
            : managedRegexPlan(snapshot.snapshotId, [0]),
        )).rejects.toThrow('verification-failed/target-materialization/regexes');
        expect(restarted.emitted.at(-1)).toMatchObject({
          diagnostic: {
            reason: 'source-regex-ledger-id-absent',
            packageId,
            entryId: managedRegexEntryIds[0],
          },
        });
        expect(adapter.regexMutations).toHaveLength(mutationCount);
        expect(reportedOperations()).toContain('apply preparation');
      },
    );

    it.each([
      ['unique signed marker Regex', false],
      ['edited body', true],
    ] as const)('follows the shared vector: %s', async (name, edited) => {
      const vector = workshopTavernUnrecordedLedgerRegexVectorsV1.find(
        (candidate) => candidate.name === name,
      );
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      adapter.state = {
        ...adapter.state,
        regexes: adapter.state.regexes.map((regex) => (
          edited && regex.id === recoveryRegexId
            ? { ...regex, replaceString: 'edited after the split' }
            : regex
        )),
      };
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      const plan = managedRegexPlan(snapshot.snapshotId, [0]);

      if (vector?.expected.status === 'stand-in') {
        await apply(restarted, plan, 'action_apply_vector_stand_in_01');
        expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
          regexId: recoveryRegexId,
        });
        return;
      }
      expect(vector?.expected.status).toBe('rejected');
        await expect(prepare(restarted, plan))
        .rejects.toThrow('verification-failed/target-materialization/regexes');
      expect(restarted.emitted.at(-1)).toMatchObject({
        diagnostic: {
          reason: 'source-regex-ledger-id-absent',
          packageId,
          entryId: managedRegexEntryIds[0],
        },
      });
      expect(reportedOperations()).toContain('apply preparation');
    });

    it('does not preserve a Regex left under an unrecorded ID', async () => {
        expect(workshopTavernPreservedLedgerRegexVectorsV1.find(
        ({ name }) => name === 'another Regex preserved',
      )?.expected).toBe(false);
      const { adapter, createRegexId } = await installAfterCollision();
      divergeFromLedger(adapter);
      const restarted = createHarness(adapter, { createRegexId });
      const snapshot = await capture(restarted);
      const mutationCount = adapter.regexMutations.length;
      const recoveryPosition = adapter.state.regexes.findIndex(({ id }) => id === recoveryRegexId) + 1;

      await expect(prepare(
        restarted,
        managedRegexPlan(snapshot.snapshotId, [0], {
          bodyMode: 'preserve-current',
        }),
      )).rejects.toThrow('verification-failed/target-materialization/regexes');
      expect(restarted.emitted.at(-1)).toMatchObject({
        diagnostic: {
          reason: 'preserved-regex-ledger-mismatch',
          packageId,
          entryId: managedRegexEntryIds[0],
        },
      });
      expect(adapter.regexMutations).toHaveLength(mutationCount);
      // Ledger A (reassigned at install) against character Regex B; the user
      // Regex holding the signed ID is not part of the comparison.
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'apply preparation',
        actionId: expect.any(String),
        reason: 'preserved-regex-ledger-mismatch',
        error: expect.objectContaining({
          evidence: {
            kind: 'regex-identity',
            check: 'ledger-recorded-regex-id',
            scope: 'character',
            recordedRegexId: remappedRegexId,
            comparedRegexId: recoveryRegexId,
            observed: [{ position: recoveryPosition, id: recoveryRegexId, enabled: true }],
            omittedObservedCount: 0,
          },
        }),
        diagnostics: expect.objectContaining({
          focusRegexIds: [remappedRegexId, recoveryRegexId],
          ledger: expect.objectContaining({ status: 'read', packageCount: 1 }),
        }),
      }));
      expect(reportedOperations()).toContain('apply preparation');
    });
  });

  describe('unmanaged marker Worldbook source', () => {
    // Installs the Worldbook release, then leaves its entry under its marker
    // without an identity while the Ledger no longer records the release.
    async function unmanagedMarkerWorldbook(
      change: (entry: WorkshopTavernHostWorldbookEntry) => WorkshopTavernHostWorldbookEntry,
    ) {
      const harness = createHarness();
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_apply_marker_worldbook_01');
      const { adapter } = harness;
      const ledger = managedLedger(adapter);
      const selection = managedComponentSelection(adapter);
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => ({
          ...worldbook,
          entries: worldbook.entries.map((current) => {
            if (current.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME) {
              return createWorkshopTavernControlEntry(
                'ledger',
                current.uid,
                { ...ledger, packages: [] },
                selection,
              );
            }
            if (current.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME) return current;
            const { extra: _extra, ...observed } = current;
            return change({ ...observed, name: entry().name });
          }),
        })),
      };
      const snapshot = await capture(harness);
      const signedPlan = plan(snapshot.snapshotId);
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_unmanaged_marker_worldbook_01',
        plan: {
          ...plan(snapshot.snapshotId, { installed: false }),
          evidence: signedPlan.evidence,
          source: {
            ...signedPlan.source,
            packages: [{
              release: planRelease(signedPlan.evidence[0]!),
              contentVersion: 1,
              entries: [{ entryId, kind: 'worldbook', enabled: true }],
            }],
          },
        },
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [artifactTransfer(signedPlan)],
      });
      return harness.emitted.at(-1);
    }

    it.each([
      ['exact marker Worldbook entry', (current: WorkshopTavernHostWorldbookEntry) => current],
      ['edited marker Worldbook entry', (current: WorkshopTavernHostWorldbookEntry) => ({
        ...current,
        content: 'locally changed content',
      })],
    ] as const)('follows the shared vector: %s', async (name, change) => {
        const vector = workshopTavernMarkerSourceVectorsV1.find(
        (candidate) => candidate.name === name,
      );
      const emitted = await unmanagedMarkerWorldbook(change);

      expect(emitted).toMatchObject(vector?.expected.status === 'exact'
        ? { type: 'prepared' }
        : {
            type: 'failure',
            code: 'verification-failed',
            diagnostic: {
              stage: 'target-materialization',
              field: 'worldbook',
              reason: 'source-marker-worldbook-mismatch',
              packageId,
              entryId,
            },
          });
      if (name === 'edited marker Worldbook entry') {
        expect(reportedOperations()).toContain('apply preparation');
      } else expect(failureReports).toEqual([]);
    });
  });

  it('adopts one exact signed marker Regex without duplicating local content', async () => {
    expect(workshopTavernMarkerSourceVectorsV1.find(
      ({ name }) => name === 'exact marker Regex',
    )?.expected).toMatchObject({ status: 'exact' });
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter, { createRegexId: regexIdSource() });
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0], {
      enabled: false,
    });

    await apply(
      harness,
      selectedPlan,
      'action_apply_exact_marker_adoption_01',
    );

    expect(adapter.state.regexes).toEqual([{
      ...existing,
      enabled: false,
    }]);
    expect(managedLedger(adapter).packages[0]?.entries[0]).toMatchObject({
      kind: 'regex',
      regexId: uncontrolledRegexId,
    });

    const reread = await capture(harness);
    const prepared = await prepare(harness, managedRegexPlan(reread.snapshotId, [0], {
      bodyMode: 'preserve-current',
      enabled: false,
    }), []);
    const edited = { ...existing, enabled: false, replaceString: 'Edited after preparation' };
    adapter.state = { ...adapter.state, regexes: [edited] };
    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_adopted_marker_again_01',
      previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(adapter.state.regexes).toEqual([edited]);
  });

  it('removes one exact signed unmanaged marker Regex and reapplies cleanly', async () => {
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const signedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    const emptyTarget = plan(snapshot.snapshotId, { installed: false });
    const selectedPlan = currentPlan({
      ...emptyTarget,
      evidence: signedPlan.evidence,
      source: {
        ...emptyTarget.source,
        packages: signedPlan.source.packages,
      },
    });

    await apply(
      harness,
      selectedPlan,
      'action_apply_unmanaged_marker_removal_01',
      [artifactTransfer(signedPlan)],
    );

    expect(adapter.state.regexes).toEqual([]);
    expect(managedLedger(adapter).packages).toEqual([]);

    const reread = await capture(harness);
    await apply(
      harness,
      plan(reread.snapshotId, { installed: false }),
      'action_apply_after_unmanaged_marker_removal_01',
      [],
    );
    expect(adapter.state.regexes).toEqual([]);
    expect(managedLedger(adapter).revision).toBe(1);
  });

  it('rejects an uncovered unmanaged marker Regex before any write', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...adoptableRegex(),
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_uncovered_marker_01',
      plan: plan(snapshot.snapshotId, { installed: false }),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-uncovered',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('rejects a tampered unmanaged marker Regex before any write', async () => {
    expect(workshopTavernMarkerSourceVectorsV1.find(
      ({ name }) => name === 'edited marker Regex',
    )?.expected).toEqual({ status: 'rejected', reason: 'marker-source-not-signed' });
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...adoptableRegex(),
        replaceString: 'locally changed body',
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const signedPlan = managedRegexPlan(snapshot.snapshotId, [0]);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_tampered_unmanaged_marker_01',
      plan: {
        ...plan(snapshot.snapshotId, { installed: false }),
        evidence: signedPlan.evidence,
        source: {
          ...signedPlan.source,
          componentSelection: null,
        },
      },
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(signedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-mismatch',
        packageId: 'mod:publisher.example',
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    ['removed', (_existing: WorkshopTavernObservedRegexV1) => []],
    ['changed', (existing: WorkshopTavernObservedRegexV1) => [{
      ...existing,
      enabled: !existing.enabled,
    }]],
  ])('rejects an adopted signed marker Regex that is %s after prepare', async (
    _change,
    changeRegexes,
  ) => {
    const adapter = new FakeAdapter();
    const existing = adoptableRegex();
    adapter.state = { ...adapter.state, regexes: [existing] };
    const harness = createHarness(adapter, { createRegexId: regexIdSource() });
    const snapshot = await capture(harness);
    const prepared = await prepare(
      harness,
      managedRegexPlan(snapshot.snapshotId, [0], { enabled: false }),
    );
    adapter.state = {
      ...adapter.state,
      regexes: changeRegexes(existing),
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: `action_apply_stale_marker_${_change}_01`,
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual(changeRegexes(existing));
  });

  it('rejects a local ownership-marker collision before creating a managed Regex', async () => {
    const adapter = new FakeAdapter();
    const marker = managedRegexMarker(0);
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(0, 'private-local-content'),
        id: uncontrolledRegexId,
        scriptName: marker,
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_managed_marker_collision_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'source-marker-regex-mismatch',
      },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([expect.objectContaining({
      id: uncontrolledRegexId,
      scriptName: marker,
      replaceString: 'private-local-content',
    })]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it('rejects an ambiguous primary UID before a Regex mutation', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{
        name: 'User Primary',
        entries: [
          { ...entry(), uid: 41, name: 'First local entry' },
          { ...entry(), uid: 41, name: 'Duplicate local entry' },
        ],
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      managedRegexPlan(snapshot.snapshotId, [0]),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_ambiguous_primary_uid_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'target-materialization', field: 'plan' },
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  it.each([
    {
      label: 'the active Regex preset',
      mutate: (adapter: FakeAdapter) => {
        adapter.state = {
          ...adapter.state,
          environment: {
            ...adapter.state.environment,
            regexExecution: {
              extensionEnabled: true,
              characterAllowed: true,
              activePreset: { apiId: 'other-preset', name: 'Another preset', allowed: true },
            },
          },
        };
      },
    },
    {
      label: 'capture coverage',
      mutate: (adapter: FakeAdapter) => {
        adapter.failGlobalRegex = true;
      },
    },
    {
      label: 'external Regex inventory',
      mutate: (adapter: FakeAdapter) => {
        adapter.state = {
          ...adapter.state,
          externalRegexes: [{
            scope: 'preset',
            regex: { ...builtinRegex(9, 'external'), id: uncontrolledRegexId },
          }],
        };
      },
    },
    {
      label: 'unreadable external Regex',
      before: (adapter: FakeAdapter) => {
        adapter.state = { ...adapter.state, unusableItems: [unreadableGlobalRegex('third-party')] };
      },
      mutate: (adapter: FakeAdapter) => {
        adapter.state = { ...adapter.state, unusableItems: [unreadableGlobalRegex(uncontrolledRegexId)] };
      },
    },
  ])('allows a Worldbook apply when only $label changes', async ({ before, mutate }) => {
    const adapter = new FakeAdapter();
    before?.(adapter);
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    mutate(adapter);

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_stale_admission_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result' });
    expect(managedLedger(adapter).packages).toHaveLength(1);
  });

  it.each([false, true])('keeps Regex submission evidence (submitted=%s)', async (submitted) => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    ), []);
    const hostAdapter = createSillyTavernWorkshopAdapter({
      createOrReplaceWorldbook() {}, getCurrentCharacterId() {},
      getCurrentCharacterName() {}, getWorldbookNames() {}, getCharWorldbookNames() {},
      getWorldbook() {}, readWorkshopWorldbookSnapshot() {},
      captureWorkshopCharacterRegexes() {}, captureWorkshopRegexExecution() {},
      getWorkshopGlobalRegexes() {}, getWorkshopPresetRegexes() {},
      setWorkshopWorldbookEntriesEnabled() {}, rebindWorkshopCharacterWorldbooks() {},
      mutateWorkshopCharacterRegexes() {
        throw Object.assign(new Error('private read failure'), submitted ? {} : {
          owner: 'daoyuan-workshop-tavern-owner',
          code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
        });
      },
    });
    adapter.mutateCharacterRegexes = mutation => hostAdapter.mutateCharacterRegexes({
      ...mutation,
      expectedRawRegexes: [{ ...target, disabled: false, placement: [1, 2, 5],
        markdownOnly: true, promptOnly: true }],
    });
    await harness.send({ ...frameBase(), type: 'apply-prepared',
      actionId: 'action_regex_submission_01', previewId: prepared.previewId });
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure',
      code: submitted ? 'partial-apply' : 'write-failed', partial: submitted,
      diagnostic: { stage: submitted ? 'apply-write' : 'apply-preflight', field: 'regexes' } });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_regex_submission_01',
      error: expect.any(Error),
    }));
    expect(adapter.state.regexes).toEqual([target]);
  });

  it.each(['duplicate-binding', 'missing-ledger', 'invalid-ledger', 'character-mismatch',
    'installation-mismatch', 'name-mismatch'] as const)(
    'retains the reason and local evidence for %s without allowing writes', async failure => {
        const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const initial = await capture(harness);
      await apply(harness, plan(initial.snapshotId), 'action_install_refusal_01');
      const scan = await adapter.scanOwnership();
      const worldbook = scan.ownershipWorldbooks[0]!;
      const binding = worldbook.controls.find(value => value.kind === 'binding')!;
      const ledger = worldbook.controls.find(value => value.kind === 'ledger')!;
      if (binding.status !== 'valid' || ledger.status !== 'valid') throw new Error('Expected installed controls');
      const controls = failure === 'duplicate-binding' ? [binding, binding, ledger]
        : failure === 'missing-ledger' ? [binding]
          : failure === 'invalid-ledger' ? [binding, { ...ledger, entry: {
            ...ledger.entry, extra: {}, content: 'private damaged ledger',
          } }] : [binding, ledger];
      const renamed = failure === 'name-mismatch';
      const mismatch = failure === 'character-mismatch' || failure === 'installation-mismatch';
      if (mismatch) {
        const record = binding.entry.extra![WORKSHOP_TAVERN_EXTRA_KEY] as {
          data: { characterId: string; installationId: string };
        };
        if (failure === 'character-mismatch') record.data.characterId = 'other.png';
        else record.data.installationId = '223e4567-e89b-42d3-a456-426614174000';
      }
      adapter.scanOwnership = async () => ({ ...scan,
        bindings: renamed ? { primary: null, additional: [] } : scan.bindings,
        ownershipWorldbooks: [{ ...worldbook, name: renamed ? '改名世界书' : worldbook.name, controls }],
      });
      adapter.calls.length = 0;
      const snapshot = await capture(harness);
      const expectedReason = failure === 'duplicate-binding' ? 'binding-count'
        : failure === 'missing-ledger' ? 'ledger-count' : failure;
      expect(snapshot.diagnostics).toContainEqual(expect.objectContaining({
        code: 'ownership-ambiguous', ownership: expect.objectContaining({
          candidates: [expect.objectContaining({ reasons: expect.arrayContaining([expectedReason]) })],
        }),
      }));
      await expect(prepare(harness, plan(snapshot.snapshotId))).rejects.toThrow('Expected prepared');
      expect(adapter.calls).toEqual([]);
      expect(JSON.stringify(snapshot.diagnostics)).not.toContain('private damaged ledger');
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it('retains bounded candidates when duplicate installations cannot be selected', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initial = await capture(harness);
    await apply(harness, plan(initial.snapshotId), 'action_install_evidence_01');
    const installed = adapter.state.worldbooks[0]!;
    const names = Array.from({ length: 20 }, (_, i) => `${i}-${'长'.repeat(200)}`);
    adapter.state = { ...adapter.state,
      bindings: { ...adapter.state.bindings, additional: names },
      worldbooks: names.map(name => ({ ...installed, name })),
    };
    const snapshot = await capture(harness);
    expect(snapshot.installation).toBeNull();
    const diagnostic = snapshot.diagnostics.find(value => value.code === 'ownership-ambiguous');
    expect(diagnostic).toMatchObject({ ownership: {
      omittedCandidateCount: 4,
      candidates: Array.from({ length: 16 }, () => expect.objectContaining({
        nameTruncated: true, bound: true, bindingCount: 1, ledgerCount: 1,
        characterMatches: true, installationMatches: true,
        reasons: ['multiple-candidates'],
      })),
    } });
    expect(JSON.stringify(diagnostic)).not.toContain('managed content');
    expect(JSON.stringify(diagnostic)).not.toContain(installationId);
  });

  it('treats owner-write Regex drift as stale before any mutation', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.beforeRegexMutation = () => {
      adapter.state = {
        ...adapter.state,
        regexes: [{ ...target, findRegex: '/owner-race/gu' }],
      };
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_owner_regex_drift_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.state.regexes).toEqual([{
      ...target,
      findRegex: '/owner-race/gu',
    }]);
    expect(adapter.calls).toEqual(['regex']);
  });

  it('carries the captured session index to the owner write boundary', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.beforeRegexMutation = () => {
      adapter.sessionIndex = 2;
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_owner_session_index_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.state.regexes).toEqual([target]);
    expect(adapter.calls).toEqual(['regex']);
  });

  it('treats an owner-boundary Regex marker collision as stale', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    );
    const prepared = await prepare(harness, selectedPlan, []);
    const collision = {
      ...target,
      id: uncontrolledRegexId,
      findRegex: '/local-collision/gu',
    };
    adapter.beforeRegexMutation = () => {
      adapter.beforeRegexMutation = null;
      adapter.state = {
        ...adapter.state,
        regexes: [...adapter.state.regexes, collision],
      };
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_owner_regex_marker_collision_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.state.regexes).toEqual([target, collision]);
    expect(adapter.calls).toEqual(['regex']);
  });

  it('applies the signed managed Regex order during an upgrade', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initialSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(initialSnapshot.snapshotId, [0, 1]),
      'action_apply_managed_order_initial_01',
    );
    expect(adapter.state.regexes.map(({ id }) => id)).toEqual([
      managedRegexIds[0],
      managedRegexIds[1],
    ]);

    const upgradeSnapshot = await capture(harness);
    await apply(
      harness,
      managedRegexPlan(upgradeSnapshot.snapshotId, [1, 0], {
        version: '1.1.0',
        sha256: upgradedArtifactSha256,
        documentSha256: upgradedReleaseDocumentSha256,
      }),
      'action_apply_managed_order_upgrade_01',
    );
    expect(adapter.state.regexes.map(({ id }) => id)).toEqual([
      managedRegexIds[1],
      managedRegexIds[0],
    ]);
  });

  it('re-prepares a verified split release and converges it after a partial upgrade', async () => {
    const adapter = new FakeAdapter();
    const initial = createHarness(adapter);
    const initialSnapshot = await capture(initial);
    await apply(
      initial,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_split_recovery_initial_01',
    );

    const upgradeSnapshot = await capture(initial);
    const upgradePlan = managedRegexPlan(upgradeSnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    const prepared = await prepare(initial, upgradePlan);
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      throw new Error('fixture managed Worldbook response lost');
    };
    await initial.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_split_recovery_partial_01',
      previewId: prepared.previewId,
    });
    expect(initial.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      // The page receives the same completion, not a generic partial flag.
      evidence: {
        persistence: {
          status: 'recorded',
          completion: 'partial-unknown',
          writes: [
            { target: 'character-regexes', outcome: 'confirmed' },
            { target: 'managed-worldbook', outcome: 'unknown' },
          ],
          omittedWriteCount: 0,
        },
        verification: { status: 'not-reached' },
        ledger: { status: 'read', revision: 1 },
      },
    });
    // The Regex write was confirmed; the lost Worldbook response leaves its
    // completion unknown rather than implying nothing was written.
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.any(Error),
      actionId: 'action_apply_split_recovery_partial_01',
      diagnostics: expect.objectContaining({
        persistence: {
          completion: 'partial-unknown',
          writes: [
            { target: 'character-regexes', outcome: 'confirmed', elapsedMs: expect.any(Number) },
            { target: 'managed-worldbook', outcome: 'unknown', elapsedMs: expect.any(Number) },
          ],
        },
        verification: { status: 'not-reached' },
      }),
    }));
    expect(managedLedger(adapter)).toMatchObject({
      revision: 1,
      packages: [{ version: '1.0.0' }],
    });
    expect(adapter.state.regexes[0]?.scriptName).toBe(
      managedRegexMarker(0, '1.1.0', upgradedArtifactSha256),
    );

    adapter.calls.length = 0;
    const restarted = createHarness(adapter);
    const recoverySnapshot = await capture(restarted);
    expect(recoverySnapshot.diagnostics).toContainEqual({
      code: 'installation-recovery-required',
    });
    expect(recoverySnapshot.installation).toMatchObject({
      revision: 1,
      packages: [{ version: '1.0.0' }],
    });
    const recoveryPlan = managedRegexPlan(recoverySnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(
      restarted,
      recoveryPlan,
      'action_apply_split_recovery_converge_01',
    );

    expect(managedLedger(adapter)).toMatchObject({
      revision: 2,
      packages: [{ version: '1.1.0' }],
    });
    expect(adapter.state.regexes).toHaveLength(1);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it.each(['content', 'order'] as const)(
    'rejects managed Regex %s drift outside the prepared target',
    async (tamperKind) => {
      const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0, 1]);
      const prepared = await prepare(harness, selectedPlan);
      tamperBeforeFinalCapture(adapter, () => {
        adapter.state = {
          ...adapter.state,
          regexes: tamperKind === 'order'
            ? [...adapter.state.regexes].reverse()
            : adapter.state.regexes.map((regex, index) => (
                index === 0
                  ? { ...regex, replaceString: 'concurrent local edit' }
                  : regex
              )),
        };
      });

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: `action_apply_final_regex_${tamperKind}_01`,
        previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'regexes',
          reason: 'readback-mismatch',
        },
      });
      expect(failureReports).toContainEqual(expect.objectContaining({
        traceId: `action_apply_final_regex_${tamperKind}_01`,
        error: expect.objectContaining({
          name: 'WorkshopTavernApplyReadbackMismatchError',
          slot: 'workshop-regexes',
        }),
      }));
    },
  );

  it('classifies a missing Card Regex target during final readback', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      [ordinaryRegexChange(snapshot, target, false)],
    ), []);
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = { ...adapter.state, regexes: [] };
    });

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_final_regex_missing_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-final-verification', field: 'character-regex', reason: 'readback-unreadable' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: 'action_apply_final_regex_missing_01',
      error: expect.objectContaining({ message: expect.stringContaining('card-regexes') }),
    }));
  });

  it.each(['content', 'missing'] as const)('detects primary Worldbook %s drift during final readback', async (change) => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore',
      content: 'private primary content',
    };
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: [primaryEntry] }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withPrimarySwitches(
      plan(snapshot.snapshotId),
      [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    );
    const prepared = await prepare(harness, selectedPlan);
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === 'User Primary'
            ? {
                ...worldbook,
                entries: change === 'missing' ? [] : worldbook.entries.map((candidate) => (
                  candidate.uid === primaryEntry.uid
                    ? { ...candidate, content: 'concurrent local edit' }
                    : candidate
                )),
              }
            : worldbook
        )),
      };
    });

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: `action_apply_final_primary_${change}_01`,
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: {
        stage: 'apply-final-verification',
        field: 'primary-worldbooks',
        reason: change === 'content' ? 'readback-mismatch' : 'readback-unreadable',
      },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      traceId: `action_apply_final_primary_${change}_01`,
      error: expect.objectContaining({
        message: expect.stringContaining('primary-worldbooks'),
      }),
    }));
  });


  it.each(['managed content', 'managed ownership', 'added binding', 'missing binding'] as const)(
    'reports partial apply and preserves concurrent %s changes during final readback',
    async (change) => {
        const adapter = new FakeAdapter();
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, plan(snapshot.snapshotId));
      const managedName = `DaoYuan Workshop · ${installationId}`;
      let concurrentState: typeof adapter.state | undefined;
      tamperBeforeFinalCapture(adapter, () => {
        if (change === 'managed content' || change === 'managed ownership') {
          adapter.state = {
            ...adapter.state,
            worldbooks: adapter.state.worldbooks.map((worldbook) => (
              worldbook.name === managedName ? {
                ...worldbook,
                entries: worldbook.entries.map((candidate) => (
                  candidate.name.startsWith('[MOD]') ? {
                    ...candidate,
                    ...(change === 'managed content'
                      ? { content: 'concurrent local edit' }
                      : { name: 'Unowned local entry' }),
                  } : candidate
                )),
              } : worldbook
            )),
          };
        } else {
          adapter.state = {
            ...adapter.state,
            bindings: {
              ...adapter.state.bindings,
              additional: change === 'added binding'
                ? [...adapter.state.bindings.additional, 'Concurrent Addon']
                : adapter.state.bindings.additional.filter((name) => name !== managedName),
            },
            worldbooks: change === 'added binding'
              ? [...adapter.state.worldbooks, { name: 'Concurrent Addon', entries: [] }]
              : adapter.state.worldbooks,
          };
        }
        concurrentState = clone(adapter.state);
      });

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: 'action_apply_final_drift_01',
        previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: change.startsWith('managed') ? 'worldbook' : 'worldbook-bindings',
          reason: 'readback-mismatch',
        },
      });
      expect(adapter.state).toEqual(concurrentState);
      expect(reportedOperations()).toContain('prepared apply');
    },
  );


  describe('stalled apply writes', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it.each(['deadline', 'session close'] as const)(
      'does not submit a Worldbook edit when its native module loads after %s',
      async (stop) => {
        const { adapter, harness, applyMessage } = await prepareApply();
        const host = createOwnerHost({ nativeWorldbooks: true });
        vi.useFakeTimers();
        const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => {
          if (stop === 'deadline') await vi.advanceTimersByTimeAsync(60_000);
          else harness.controller.invalidate();
          return host.loadWorldInfoModule();
        });
        adapter.replaceWorldbook = createSillyTavernWorkshopAdapter(bridge).replaceWorldbook;
        await harness.send(applyMessage('action_apply_load_worldbook'));

        expect(host.writesOf('editWorldbook')).toEqual([]);
        expect(harness.emitted.at(-1)).toMatchObject({
          type: 'failure',
          code: stop === 'deadline' ? 'partial-apply' : 'session-invalid',
          evidence: { persistence: { writes: [{
            target: 'managed-worldbook', outcome: stop === 'deadline' ? 'unknown' : 'not-submitted',
          }] } },
        });
      },
    );

    it.each(['before persistence', 'during confirmation'] as const)(
      'reports a timeout %s and fences late completion without continuing the plan',
      async (stage) => {
        const { adapter, harness, applyMessage } = await prepareApply();
        const write = adapter.replaceWorldbook.bind(adapter);
        const started = deferred();
        const pending = deferred();
        adapter.replaceWorldbook = async (...args) => {
          started.resolve();
          if (stage === 'before persistence') await pending.promise;
          await write(...args);
          if (stage === 'during confirmation') await pending.promise;
        };
        vi.useFakeTimers();
        const actionId = 'action_apply_stalled_0123456789';
        const applying = harness.send(applyMessage(actionId));
        await started.promise;
        let idleFinished = false;
        const idle = harness.controller.whenIdle().then(() => { idleFinished = true; });
        await vi.advanceTimersByTimeAsync(59_000);
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'apply-state', state: 'mutating' });
        await vi.advanceTimersByTimeAsync(1_000);

        expect(harness.emitted.at(-1)).toMatchObject({
          type: 'failure', actionId, code: 'partial-apply', partial: true,
          diagnostic: { stage: 'apply-write', field: 'worldbook', reason: 'host-operation-timeout' },
          evidence: {
            persistence: { completion: 'unknown', writes: [{ target: 'managed-worldbook', outcome: 'unknown' }] },
            verification: { status: 'not-reached' },
          },
        });
        expect(failureReports).toHaveLength(1);
        expect(failureReports).toContainEqual(expect.objectContaining({
          operation: 'prepared apply',
          actionId,
          traceId: actionId,
          reason: 'host-operation-timeout',
          // One stalled target groups as one issue whatever the elapsed time.
          fingerprint: ['tavern', 'prepared apply', 'host-operation-timeout', 'managed-worldbook'],
          error: expect.objectContaining({ timeoutMs: 60_000, writeTarget: 'managed-worldbook' }),
          evidence: expect.objectContaining({
            timeoutMs: 60_000, writeTarget: 'managed-worldbook', elapsedMs: expect.any(Number),
          }),
          diagnostics: expect.objectContaining({ partial: true }),
        }));
        const failure = harness.emitted.at(-1);
        if (failure?.type !== 'failure') throw new TypeError('Expected timed-out write');
        expect(failure.evidence?.hostRead).toBeUndefined();
        expect(idleFinished).toBe(false);
        expect(adapter.state.worldbooks.length).toBe(stage === 'before persistence' ? 0 : 1);
        const scans = adapter.scanCount;
        await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId: 'action_busy_capture_0123456789' });
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'busy' });
        expect(adapter.scanCount).toBe(scans);
        await harness.send({ ...frameBase(), type: 'cancel', actionId: 'action_busy_cancel_0123456789' });
        expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'busy' });

        pending.resolve();
        await applying;
        await idle;
        expect(adapter.state.worldbooks).toHaveLength(1);
        expect(adapter.calls).not.toContain('rebind');
        expect(adapter.scanCount).toBe(scans);
        expect(harness.emitted.filter(event => event.actionId === actionId
          && (event.type === 'failure' || event.type === 'result'))).toEqual([failure]);
        expect(harness.runtimeRefreshes).toEqual([]);
        const recovered = await capture(harness);
        expect(recovered.worldbookEntries).toMatchObject([{ entry: { enabled: true } }]);
        await apply(harness, plan(recovered.snapshotId, { enabled: false }), 'action_apply_after_timeout');
        expect(adapter.state.worldbooks[0]!.entries.find(({ name }) => name.startsWith('[MOD]')))
          .toMatchObject({ enabled: false });
      },
    );

    it('retains the timeout outcome when the host later rejects after session invalidation', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const started = deferred();
      const pending = deferred();
      adapter.replaceWorldbook = () => {
        started.resolve();
        return pending.promise;
      };
      vi.useFakeTimers();
      const actionId = 'action_apply_late_failure_0123456789';
      const applying = harness.send(applyMessage(actionId));
      await started.promise;
      await vi.advanceTimersByTimeAsync(60_000);
      const failure = harness.emitted.at(-1);
      expect(failure).toMatchObject({ type: 'failure', code: 'partial-apply' });
      harness.controller.invalidate();
      pending.reject(new Error('Late host failure'));
      await applying;
      expect(harness.emitted.filter(event => event.actionId === actionId
        && (event.type === 'failure' || event.type === 'result'))).toEqual([failure]);
      expect(harness.adapter.calls).not.toContain('rebind');
    });
  });

  describe('final capture recovery', () => {
    const managedWrites = [
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ];

    afterEach(() => { vi.restoreAllMocks(); });

    it('does not report an acknowledged Worldbook as durable when final reads fail', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      adapter.worldbookWritesSubmitted = true;
      failFinalCapture(adapter, finalCaptureTimeout());

      await harness.send(applyMessage('action_apply_submitted_unreadable_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'partial-apply', partial: true,
        evidence: {
          persistence: {
            completion: 'partial-unknown', confirmedWriteCount: 1,
            writes: [
              { target: 'managed-worldbook', outcome: 'unknown' },
              { target: 'character-binding', outcome: 'confirmed' },
            ],
          },
          verification: { status: 'unreadable' },
        },
      });
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('returns the result when one recovery readback verifies the target', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const actionId = 'action_apply_final_recovered_01';

      await harness.send(applyMessage(actionId));

      const outcome = harness.emitted.at(-1);
      expect(outcome).toMatchObject({ type: 'result', actionId, partial: false });
      if (outcome?.type !== 'result') throw new TypeError('Expected the recovered apply result');
      expect(decodeWorkshopTavernSnapshotBytes(outcome.snapshotBytes).installation)
        .toMatchObject({ installationId });
      // Preflight, the failed final capture and one recovery readback; no write repeats.
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toHaveLength(1);
      // The stall that needed recovery stays visible to Console and Sentry.
      // It is a child of the apply: the same action and trace.
      expect(failureReports).toHaveLength(1);
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'final capture',
        error: expect.any(WorkshopTavernAdapterError),
        actionId,
        traceId: actionId,
        diagnostics: expect.objectContaining({
          diagnostic: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          persistence: expect.objectContaining({ completion: 'confirmed' }),
        }),
      }));

      await harness.send(applyMessage(actionId));
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', snapshotId: outcome.snapshotId });
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toHaveLength(1);
    });

    it('reports drift found by the recovery readback and writes nothing to repair it', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const managedName = `DaoYuan Workshop · ${installationId}`;
      let driftedState: typeof adapter.state | undefined;
      failFinalCaptureOnce(adapter, finalCaptureTimeout(), () => {
        adapter.state = {
          ...adapter.state,
          worldbooks: adapter.state.worldbooks.map((worldbook) => (
            worldbook.name === managedName
              ? {
                  ...worldbook,
                  entries: worldbook.entries.map((candidate) => (
                    candidate.name.startsWith('[MOD]')
                      ? { ...candidate, content: 'concurrent local edit' }
                      : candidate
                  )),
                }
              : worldbook
          )),
        };
        driftedState = clone(adapter.state);
      });

      await harness.send(applyMessage('action_apply_final_recovery_drift_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'worldbook',
          reason: 'readback-mismatch',
        },
        evidence: {
          persistence: { completion: 'confirmed', confirmedWriteCount: 2 },
          verification: { status: 'mismatch', slot: 'managed-worldbook' },
        },
      });
      expect(adapter.state).toEqual(driftedState);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('keeps the writes confirmed but unverified when the recovery readback fails too', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const readFailure = finalCaptureTimeout();
      const scansBefore = adapter.scanCount;
      failFinalCapture(adapter, readFailure);
      const actionId = 'action_apply_final_capture_failure_01';

      await harness.send(applyMessage(actionId));

      const failure = {
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-final-verification',
          field: 'worldbook-entry',
          reason: 'host-operation-timeout',
        },
        evidence: {
          persistence: { completion: 'confirmed', confirmedWriteCount: 2 },
          verification: { status: 'unreadable', slot: null },
        },
      };
      expect(harness.emitted.at(-1)).toMatchObject(failure);
      // Preflight, the failed final capture and exactly one recovery readback.
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
      // The first failure is reported under the apply's trace. The apply's
      // failure wraps that same thrown read failure, so it is not reported again.
      expect(failureReports).toHaveLength(1);
      expect(failureReports).toContainEqual(expect.objectContaining({
        operation: 'final capture',
        error: readFailure,
        actionId,
        traceId: actionId,
        diagnostics: expect.objectContaining({
          diagnostic: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          partial: true,
          persistence: expect.objectContaining({ completion: 'confirmed' }),
          recovery: 'readback-retried',
        }),
      }));

      // The stored failure replays without another read or write.
      await harness.send(applyMessage(actionId));
      expect(harness.emitted.at(-1)).toMatchObject(failure);
      expect(adapter.scanCount - scansBefore).toBe(3);
      expect(adapter.calls).toEqual(managedWrites);

      // Reading again later, as the page asks, sees the committed installation.
      adapter.scanError = null;
      expect(await capture(harness)).toMatchObject({ installation: { installationId } });
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not start a recovery readback after the session closed', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      // The final capture fails as the session closes, and would keep failing.
      tamperBeforeFinalCapture(adapter, () => {
        harness.controller.invalidate();
        adapter.scanError = finalCaptureTimeout();
      });

      await harness.send(applyMessage('action_apply_final_closed_before_recovery_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-final-verification', reason: 'host-operation-timeout' },
      });
      expect(adapter.scanCount - scansBefore).toBe(2);
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not report success when the session closes during the recovery readback', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const recovery = holdRecoveryReadback(adapter);
      const actionId = 'action_apply_final_closed_during_recovery_01';

      const pendingApply = harness.send(applyMessage(actionId));
      await recovery.started;
      harness.controller.invalidate();
      recovery.release();
      await pendingApply;

      // The target may well have been saved, but this session can no longer say so.
      expect(harness.emitted.find((event) => event.type === 'result')).toBeUndefined();
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId,
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-final-verification', field: 'snapshot', reason: 'session-closed' },
        evidence: { verification: { status: 'session-invalidated' } },
      });
      expect(adapter.calls).toEqual(managedWrites);
      expect(harness.runtimeRefreshes).toEqual([]);
    });

    it('refuses cancellation while the recovery readback runs, then finishes the apply', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      failFinalCaptureOnce(adapter, finalCaptureTimeout());
      const recovery = holdRecoveryReadback(adapter);
      const actionId = 'action_apply_final_cancel_during_recovery_01';

      const pendingApply = harness.send(applyMessage(actionId));
      await recovery.started;
      await harness.send({ ...frameBase(), type: 'cancel', actionId: 'action_cancel_recovery_01' });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId: 'action_cancel_recovery_01',
        code: 'busy',
      });
      recovery.release();
      await pendingApply;

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', actionId, partial: false });
      expect(adapter.calls).toEqual(managedWrites);
    });

    it('does not read back after a write whose completion is unknown', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const scansBefore = adapter.scanCount;
      // The owner's durable confirmation timed out: the file may or may not hold the target.
      adapter.beforeWorldbookReplacement = () => {
        adapter.beforeWorldbookReplacement = null;
        throw new WorkshopTavernAdapterError({
          stage: 'apply-write',
          field: 'worldbook',
          reason: 'host-operation-timeout',
        });
      };

      await harness.send(applyMessage('action_apply_unknown_completion_01'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        evidence: {
          persistence: {
            completion: 'unknown',
            writes: [{ target: 'managed-worldbook', outcome: 'unknown' }],
          },
          verification: { status: 'not-reached' },
        },
      });
      // Only the preflight read ran: nothing was verified, recovered or rewritten.
      expect(adapter.scanCount - scansBefore).toBe(1);
      expect(adapter.calls).toEqual([managedWrites[0]]);
      expect(harness.runtimeRefreshes).toEqual([]);
    });
  });

  it.each(['session-closed', 'character-changed'] as const)('labels a %s invalidation during final verification without changing recovery', async (invalidation) => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    tamperBeforeFinalCapture(adapter, () => {
      if (invalidation === 'session-closed') {
        harness.controller.invalidate();
        return;
      }
      // The final scan still sees the pinned character; the host event lands during readback.
      adapter.getCurrentCharacterId = async () => 'switched-avatar.png';
      void harness.controller.handleCharacterChange((event) => harness.emitted.push(event));
    });
    const actionId = `action_apply_final_${invalidation}_01`;

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId,
      previewId: prepared.previewId,
    });

    expect(harness.emitted.find((event) => event.type === 'failure' && event.actionId === actionId)).toMatchObject({
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-final-verification', field: 'snapshot', reason: invalidation },
    });
    const reported = expect.objectContaining({
      name: 'WorkshopTavernFinalSessionInvalidatedError',
      message: expect.stringContaining('session-invalidated'),
      invalidation,
    });
    expect(failureReports).toContainEqual(expect.objectContaining({ traceId: actionId, error: reported }));
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: reported,
      actionId,
      reason: invalidation,
      diagnostics: expect.objectContaining({ partial: true }),
    }));
  });

  describe('Worldbook writes an owner refuses before submission', () => {
    /** The terminal of a refused write: stale, nothing written, and the comparison that refused it. */
    const refusal = (reason: string, target: 'managed-worldbook' | 'primary-worldbook') => ({
      type: 'failure',
      code: 'stale',
      partial: false,
      diagnostic: { stage: 'apply-write', field: 'worldbook', reason },
      evidence: { persistence: { completion: 'not-submitted', writes: [{ target, outcome: 'conflict-not-applied' }] } },
    });

    it.each([
      {
        guard: 'a different local edit in the World Info cache',
        reason: 'conflict-cache-diverged',
        refuse: (host: OwnerHost, name: string) => {
          host.worldInfoCache.set(name, { entries: { 0: persistedWorldbookEntry({ uid: 0, comment: 'Local edit' }) } });
        },
      },
      {
        guard: 'an existing book whose name differs only by case',
        reason: 'conflict-target-exists',
        refuse: (host: OwnerHost, name: string) => {
          host.server.worldNames = [name.toLowerCase()];
        },
      },
    ])('names $guard as $reason', async ({ reason, refuse }) => {
      const { adapter, harness, applyMessage } = await prepareApply();
      const host = createOwnerHost({ nativeWorldbooks: true });
      const owner = createSillyTavernWorkshopAdapter(
        createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule),
      );
      adapter.replaceWorldbook = (...args: Parameters<WorkshopTavernAdapter['replaceWorldbook']>) => {
        refuse(host, args[0]);
        return owner.replaceWorldbook(...args);
      };
      await harness.send(applyMessage('action_apply_refused_worldbook'));

      expect(harness.emitted.at(-1)).toMatchObject(refusal(reason, 'managed-worldbook'));
      expect(host.writesOf('editWorldbook')).toEqual([]);
      // An expected refusal is no fault to report.
      expect(reportedOperations()).toEqual([]);
    });

    it('names a stored target that changed under a compatibility writer', async () => {
      const adapter = new FakeAdapter();
      adapter.state = {
        ...adapter.state,
        bindings: { primary: 'User Primary', additional: [] },
        worldbooks: [{ name: 'User Primary', entries: [{ ...entry(), uid: 41, name: 'Local entry' }] }],
      };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const prepared = await prepare(harness, withPrimarySwitches(
        plan(snapshot.snapshotId, { installed: false }),
        [{ sourceId: snapshot.worldbookEntries[0]!.sourceId, enabled: false }],
      ), []);
      // Another tab switched the entry off after the capture.
      const host = createOwnerHost();
      host.server.worldbooks.set('User Primary', {
        entries: { 41: persistedWorldbookEntry({ uid: 41, comment: 'Local entry', disable: true }) },
      });
      // An adapter released before the apply writers rereads the target itself.
      const owner = createSillyTavernWorkshopAdapter({
        ...createWorkshopTavernOwnerBridge(host.window),
        applyWorldbookWrites: undefined,
      });
      adapter.setWorldbookEntriesEnabled = (...args) => owner.setWorldbookEntriesEnabled(...args);
      await harness.send({
        ...frameBase(), type: 'apply-prepared', actionId: 'action_apply_changed_switch', previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject(refusal('conflict-target-changed', 'primary-worldbook'));
      expect(host.writesOf('editWorldbook')).toEqual([]);
      expect(reportedOperations()).toEqual([]);
    });

    it('keeps a refusal from an owner released before refusals named their comparison', async () => {
      const { adapter, harness, applyMessage } = await prepareApply();
      // The shipped owner's refusal: its code and owner, without a comparison.
      const shipped = Object.assign(new TypeError('Workshop Worldbook target changed'), {
        code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner',
      });
      const owner = createSillyTavernWorkshopAdapter({
        ...createWorkshopTavernOwnerBridge(createOwnerHost().window),
        applyWorldbookWrites: undefined,
        createOrReplaceWorldbook: () => { throw shipped; },
      });
      adapter.replaceWorldbook = owner.replaceWorldbook;
      await harness.send(applyMessage('action_apply_shipped_refusal'));

      expect(harness.emitted.at(-1)).toMatchObject(refusal('conflict-unclassified', 'managed-worldbook'));
      expect(reportedOperations()).toEqual([]);
    });
  });

  it('sends a known partial change when the failed write was proved not applied', async () => {
    const adapter = new FakeAdapter();
    const initial = createHarness(adapter);
    const initialSnapshot = await capture(initial);
    await apply(
      initial,
      managedRegexPlan(initialSnapshot.snapshotId, [0]),
      'action_apply_partial_confirmed_initial_01',
    );
    const upgradeSnapshot = await capture(initial);
    const prepared = await prepare(initial, managedRegexPlan(upgradeSnapshot.snapshotId, [0], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    }));
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      throw new WorkshopTavernMutationConflictError();
    };

    await initial.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_partial_confirmed_01',
      previewId: prepared.previewId,
    });

    expect(initial.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      evidence: {
        persistence: {
          completion: 'partial-confirmed',
          writes: [
            { target: 'character-regexes', outcome: 'confirmed' },
            { target: 'managed-worldbook', outcome: 'conflict-not-applied' },
          ],
        },
      },
    });
    // The Tavern runtime's own event states the same completion.
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.any(Error),
      actionId: 'action_apply_partial_confirmed_01',
      diagnostics: expect.objectContaining({ persistence: expect.objectContaining({ completion: 'partial-confirmed' }) }),
    }));
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('reports where final readback departs from the target without compared content', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === managedName ? {
            ...worldbook,
            entries: worldbook.entries.map((candidate) => (
              candidate.name.startsWith('[MOD]')
                ? { ...candidate, content: 'private concurrent edit' }
                : candidate
            )),
          } : worldbook
        )),
      };
    });
    const actionId = 'action_apply_final_difference_01';

    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId, previewId: prepared.previewId });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
      evidence: {
        persistence: { status: 'recorded', completion: 'confirmed' },
        verification: { status: 'mismatch', slot: 'managed-worldbook' },
      },
    });
    expect(failureReports).toHaveLength(1);
    const { operation, error: reported, actionId: reportedActionId, diagnostics } = failureReports[0]!;
    expect(operation).toBe('prepared apply');
    expect(reportedActionId).toBe(actionId);
    expect(diagnostics).toMatchObject({
      partial: true,
      persistence: { completion: 'confirmed' },
      verification: { status: 'mismatch', slot: 'managed-worldbook' },
    });
    expect(reported).toMatchObject({
      name: 'WorkshopTavernApplyReadbackMismatchError',
      slot: 'managed-worldbook',
      message: expect.stringContaining('first difference at $.entries[0].content'),
      differences: [{
        path: '$.entries[0].content',
        observed: 'string',
        target: 'string',
        observedLength: 'private concurrent edit'.length,
        targetLength: 'managed content'.length,
        firstDifferenceIndex: 0,
      }],
      differencesTruncated: false,
    });
    const uploaded = JSON.stringify({ ...(reported as object), message: (reported as Error).message });
    expect(uploaded).not.toContain('private concurrent edit');
    expect(uploaded).not.toContain('managed content');
    expect(failureReports).toContainEqual(expect.objectContaining({ traceId: actionId, error: reported }));
  });

  it('masks host-persisted metadata keys and bounds the reported differences', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const planted = Object.fromEntries(Array.from({ length: 9 }, (_, index) => (
      [`AliceSecretLore${index}`, `planted secret ${index}`]
    )));
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((worldbook) => (
          worldbook.name === managedName ? {
            ...worldbook,
            entries: worldbook.entries.map((candidate) => {
              if (!candidate.name.startsWith('[MOD]')) return candidate;
              const identity = candidate.extra?.daoyuanWorkshopEntry as Readonly<{ data: object }>;
              return {
                ...candidate,
                extra: { ...candidate.extra, daoyuanWorkshopEntry: { ...identity, data: { ...identity.data, ...planted } } },
              };
            }),
          } : worldbook
        )),
      };
    });

    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId: 'action_apply_final_masked_01', previewId: prepared.previewId });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
    });
    const reported = failureReports[0]?.error;
    const masked = { path: '$.entries[0].extra.daoyuanWorkshopEntry[?][?]', observed: 'string', target: 'missing' };
    expect(reported).toMatchObject({
      slot: 'managed-worldbook',
      differences: Array.from({ length: 8 }, () => masked),
      differencesTruncated: true,
    });
    const uploaded = JSON.stringify({ ...(reported as object), message: (reported as Error).message });
    expect(uploaded).not.toContain('AliceSecretLore');
    expect(uploaded).not.toContain('planted secret');
  });

  it('keeps an uncomparable final readback as the cause instead of a bare mismatch', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    tamperBeforeFinalCapture(adapter, () => {
      adapter.state = {
        ...adapter.state,
        bindings: { ...adapter.state.bindings, additional: [...adapter.state.bindings.additional, '\uD800'] },
      };
    });

    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId: 'action_apply_final_uncomparable_01', previewId: prepared.previewId });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook-bindings', reason: 'readback-uncomparable' },
    });
    expect(failureReports).toContainEqual(expect.objectContaining({
      operation: 'prepared apply',
      error: expect.objectContaining({
        name: 'WorkshopTavernApplyReadbackMismatchError',
        slot: 'bindings',
        message: expect.stringContaining('could not compare slot bindings'),
        cause: expect.objectContaining({ message: expect.stringContaining('unpaired Unicode surrogate') }),
        differences: [{ path: '$.additional', observed: 'array', target: 'array', observedLength: 2, targetLength: 1 }],
      }),
      actionId: 'action_apply_final_uncomparable_01',
      diagnostics: expect.objectContaining({ partial: true }),
    }));
  });



  it.each(['id', 'scriptName'] as const)(
    'checks built-in Regex uniqueness by UUID when %s is duplicated',
    async (duplicateField) => {
        const adapter = new FakeAdapter();
      const target = builtinRegex(0, 'ordinary-target');
      const other = builtinRegex(1, 'other');
      const duplicate = {
        ...other,
        [duplicateField]: target[duplicateField],
      };
      adapter.state = { ...adapter.state, regexes: [target, duplicate] };
      const harness = createHarness(adapter);
      const snapshot = await capture(harness);
      const selectedPlan = withCardRegexes(
        plan(snapshot.snapshotId, { installed: false }),
        [ordinaryRegexChange(snapshot, target, false)],
      );

      if (duplicateField === 'id') {
        await expect(prepare(harness, selectedPlan, [])).rejects.toThrow('Expected prepared');
        expect(adapter.calls).toEqual([]);
      } else {
        await apply(harness, selectedPlan, 'apply-same-name-distinct-id', []);
        expect(adapter.state.regexes.find(({ id }) => id === target.id)?.enabled).toBe(false);
        expect(adapter.state.regexes.find(({ id }) => id === duplicate.id)).toEqual(duplicate);
      }
      if (duplicateField === 'id') {
        expect(reportedOperations()).toContain('apply preparation');
      } else expect(failureReports).toEqual([]);
    },
  );

  it('applies two same-name built-in Regex changes by their distinct UUIDs', async () => {
    const adapter = new FakeAdapter();
    const first = builtinRegex(0, 'first');
    const second = { ...builtinRegex(1, 'second'), scriptName: first.scriptName };
    adapter.state = { ...adapter.state, regexes: [first, second] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selected = withCardRegexes(plan(snapshot.snapshotId, { installed: false }), [
      ordinaryRegexChange(snapshot, first, false), ordinaryRegexChange(snapshot, second, false),
    ]);
    await apply(harness, selected, 'apply-two-same-name-regexes', []);
    expect(adapter.state.regexes).toEqual([
      { ...first, enabled: false }, { ...second, enabled: false },
    ]);
  });

  it('atomically replaces the exact built-in group from the fresh Regex list', async () => {
    const adapter = new FakeAdapter();
    const legacyRegexes = Array.from({ length: 8 }, (_, index) => (
      builtinRegex(index, `legacy-${index}`)
    ));
    const unrelated = builtinRegex(9, 'unrelated');
    adapter.state = {
      ...adapter.state,
      regexes: [legacyRegexes[0], unrelated, ...legacyRegexes.slice(1)],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      implementationChanges(
        snapshot,
        legacyRegexes,
        {
          sourceComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
          targetComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
          targetPrefix: 'workshop',
        },
      ).map((change, index) => (
        index === 3
          ? { ...change, target: { ...change.target, enabled: false } }
          : change
      )),
    );
    const prepared = await prepare(harness, selectedPlan, []);

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_builtin_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)?.type).toBe('result');
    expect(adapter.calls.filter((call) => call === 'regex')).toHaveLength(1);
    expect(adapter.state.regexes.map(({ id }) => id)).toEqual([
      legacyRegexes[0].id,
      unrelated.id,
      ...legacyRegexes.slice(1).map(({ id }) => id),
    ]);
    expect(adapter.state.regexes.find(({ id }) => id === unrelated.id))
      .toEqual(unrelated);
    expect(adapter.state.regexes
      .filter(({ id }) => legacyRegexes.some((legacy) => legacy.id === id))
      .map(({ replaceString }) => replaceString))
      .toEqual(Array.from({ length: 8 }, (_, index) => `workshop-${index}`));
    expect(adapter.state.regexes.find(
      ({ id }) => id === legacyRegexes[3].id,
    )?.enabled).toBe(false);
    expect(managedLedger(adapter).packages).toEqual([]);
  });

  it('switches the reviewed built-in group back to the legacy implementation', async () => {
    const adapter = new FakeAdapter();
    const workshopRegexes = Array.from({ length: 8 }, (_, index) => (
      builtinRegex(index, `workshop-${index}`, index % 2 === 0)
    ));
    adapter.state = { ...adapter.state, regexes: workshopRegexes };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      implementationChanges(snapshot, workshopRegexes, {
        sourceComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        targetComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
        targetPrefix: 'legacy',
      }),
    );

    await apply(harness, selectedPlan, 'action_apply_builtin_legacy_01', []);

    expect(adapter.state.regexes.map(({ replaceString }) => replaceString))
      .toEqual(Array.from({ length: 8 }, (_, index) => `legacy-${index}`));
    expect(adapter.state.regexes.map(({ enabled }) => enabled))
      .toEqual(workshopRegexes.map(({ enabled }) => enabled));
  });

  it('upgrades outdated reviewed Workshop bodies in place and verifies them in the final readback', async () => {
    const adapter = new FakeAdapter();
    const outdatedRegexes = Array.from({ length: 8 }, (_, index) => builtinRegex(
      index,
      workshopCharacterPoolSupersededReplaceStrings('5.2.0', index)[0]!,
      index % 2 === 0,
    ));
    const unrelated = builtinRegex(9, 'unrelated');
    adapter.state = { ...adapter.state, regexes: [...outdatedRegexes, unrelated] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const changes = outdatedRegexes.map((regex, index) => {
      const source = {
        sourceId: snapshot.regexes.find(
          ({ regex: candidate }) => candidate.id === regex.id,
        )!.sourceId,
        entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].generatedEntryId,
        componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
        enabled: regex.enabled,
        content: regexContent(regex),
      };
      return {
        source,
        target: {
          ...source,
          content: upgradeWorkshopCharacterPoolSupersededRegex(index, source.content)!,
        },
      };
    });
    const base = plan(snapshot.snapshotId, { installed: false });
    const upgradePlan = workshopTavernApplyPlanSchemaV2.parse({
      ...base,
      source: { ...base.source, cardRegexes: changes.map(({ source }) => source) },
      target: { ...base.target, cardRegexes: changes.map(({ target }) => target) },
    });
    // Scripts receives the upgrade as frame v2 through its own decoder.
    const frame = workshopTavernFrameMessageCodec.encode({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_upgrade_01',
      plan: upgradePlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [],
    });
    expect(frame.schemaVersion).toBe(2);
    await harness.send(workshopTavernFrameMessageCodec.decode(frame).data);
    const prepared = harness.emitted.at(-1);
    if (prepared?.type !== 'prepared') throw new TypeError('Expected prepared upgrade');

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_upgrade_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)?.type).toBe('result');
    expect(adapter.calls.filter((call) => call === 'regex')).toHaveLength(1);
    expect(adapter.state.regexes).toEqual([
      ...outdatedRegexes.map((regex, index) => ({
        ...regex,
        findRegex: workshopCharacterPoolFindRegex(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].slot,
        ),
        replaceString: workshopCharacterPoolReplaceString('5.2.0', index),
      })),
      unrelated,
    ]);
  });

  it('rejects built-in content drift before the first mutation', async () => {
    const adapter = new FakeAdapter();
    const legacyRegexes = Array.from({ length: 8 }, (_, index) => (
      builtinRegex(index, `legacy-${index}`)
    ));
    adapter.state = { ...adapter.state, regexes: legacyRegexes };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = withCardRegexes(
      plan(snapshot.snapshotId, { installed: false }),
      implementationChanges(snapshot, legacyRegexes, {
        sourceComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
        targetComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        targetPrefix: 'workshop',
      }),
    );
    const prepared = await prepare(harness, selectedPlan, []);
    adapter.state = {
      ...adapter.state,
      regexes: adapter.state.regexes.map((regex, index) => (
        index === 0 ? { ...regex, findRegex: '/custom/u' } : regex
      )),
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_builtin_drift_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
  });

  it('preserves unrelated Regex drift when no character Regex write is needed', async () => {
    const harness = createHarness();
    const unrelated = { ...builtinRegex(9, 'local'), id: uncontrolledRegexId };
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: [unrelated],
    };
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    harness.adapter.state = {
      ...harness.adapter.state,
      regexes: [{ ...unrelated, findRegex: '/changed-locally/gu' }],
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_000002',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'result',
    });
    expect(harness.adapter.calls).not.toEqual([]);
    expect(harness.adapter.state.regexes).toEqual([{
      ...unrelated,
      findRegex: '/changed-locally/gu',
    }]);
  });

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'reports rejected %s verification before any Tavern write',
    async (stage) => {
        const harness = createHarness();
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      const registrySnapshot = registrySnapshotTransfer();
      registrySnapshot.descriptorBytes[0] = 255;
      const artifacts = [artifactTransfer(selectedPlan)];
      artifacts[0].artifactBytes[0] = 255;
      harness.verify.mockImplementationOnce(async (input) => {
        expect(input).toMatchObject({ registrySnapshot, artifacts });
        throw new WorkshopDymodVerificationError(stage);
      });
      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_bad_material_01',
        plan: selectedPlan,
        registrySnapshot,
        artifacts,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
        diagnostic: { stage: 'artifact-verification', field: stage },
      });
      expect(harness.adapter.calls).toEqual([]);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'reports crypto failure at %s with the current host protocol before writes',
    async (stage) => {
        const harness = createHarness();
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      harness.verify.mockRejectedValueOnce(new WorkshopDymodCryptoError(
        stage,
        new CryptoOperationError(
          'CRYPTO_ALGORITHM_UNSUPPORTED', 'Ed25519', 'import-key',
          { cause: new DOMException('private browser detail', 'NotSupportedError') },
        ),
      ));

      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_prepare_crypto_01',
        plan: selectedPlan,
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: [artifactTransfer(selectedPlan)],
      });

      const failure = harness.emitted.at(-1);
      expect(failure).toMatchObject({
        type: 'failure',
        code: 'host-incompatible',
        partial: false,
        diagnostic: { stage: 'artifact-verification', field: stage },
      });
      expect(workshopTavernHostMessageDataSchemaV7.safeParse(failure).success).toBe(true);
      expect(JSON.stringify(failure)).not.toContain('private browser detail');
      expect(harness.adapter.calls).toEqual([]);
      expect(harness.emitted.some((message) => message.type === 'prepared')).toBe(false);
      expect(reportedOperations()).toContain('apply preparation');
    },
  );


  it.each([
    ['clock rollback', 99],
    ['expiry', 200],
  ] as const)(
    'rechecks Registry authority %s before the first Tavern write',
    async (boundary, applyNow) => {
      let now = 150;
      const harness = createHarness(new FakeAdapter(), { now: () => now });
      const snapshot = await capture(harness);
      const selectedPlan = plan(snapshot.snapshotId);
      const verification = verifiedTransportFor(
        selectedPlan,
        [artifactTransfer(selectedPlan)],
      );
      harness.verify.mockResolvedValueOnce({
        ...verification,
        registry: {
          ...verification.registry,
          validFromEpochMilliseconds: 100,
          expiresAtEpochMilliseconds: 200,
        },
      });
      const prepared = await prepare(harness, selectedPlan);
      now = applyNow;

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: `action_apply_registry_${boundary.replace(' ', '_')}_01`,
        previewId: prepared.previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
        diagnostic: {
          stage: 'artifact-verification',
          field: 'registry-snapshot',
        },
      });
      expect(harness.adapter.calls).toEqual([]);
    },
  );

  it('stops after a failed first-install binding and reports partial state', async () => {
    const adapter = new FakeAdapter();
    adapter.failRebind = true;
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_000003',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(adapter.calls).toEqual([
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ]);
    expect(adapter.state.bindings.additional).toEqual([]);
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('keeps the actual write stage when a later operation was not submitted', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    adapter.rebindCurrentCharacter = async () => {
      throw new WorkshopTavernAdapterError(
        { stage: 'apply-preflight', field: 'worldbook-bindings' },
        { cause: new Error('binding read failed') },
        'not-submitted',
      );
    };
    await harness.send({
      ...frameBase(), type: 'apply-prepared',
      actionId: 'action_later_not_submitted_01', previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'partial-apply', partial: true,
      diagnostic: { stage: 'apply-write', field: 'worldbook-bindings' },
    });
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(adapter.state.bindings.additional).toEqual([]);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('does not replace a same-name local Worldbook created at the owner boundary', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    const managedName = `DaoYuan Workshop · ${installationId}`;
    const localEntry = {
      ...entry(),
      uid: 901,
      name: 'Concurrent local Worldbook',
      content: 'must remain local',
    };
    adapter.beforeWorldbookReplacement = () => {
      adapter.beforeWorldbookReplacement = null;
      adapter.state = {
        ...adapter.state,
        worldbooks: [...adapter.state.worldbooks, {
          name: managedName,
          entries: [localEntry],
        }],
      };
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_worldbook_owner_collision_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.state.worldbooks).toEqual([{
      name: managedName,
      entries: [localEntry],
    }]);
    expect(adapter.state.bindings.additional).toEqual([]);
  });

  it('preserves a concurrent binding change and reports the partial install', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    adapter.beforeRebind = () => {
      adapter.beforeRebind = null;
      adapter.state = {
        ...adapter.state,
        bindings: {
          primary: 'Concurrent Primary',
          additional: ['Concurrent Addon'],
        },
      };
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_binding_owner_conflict_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(adapter.state.bindings).toEqual({
      primary: 'Concurrent Primary',
      additional: ['Concurrent Addon'],
    });
    expect(adapter.state.worldbooks).toHaveLength(1);
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('recovers a unique orphan install only after its source-target plan is confirmed', async () => {
    const adapter = new FakeAdapter();
    adapter.failRebind = true;
    const first = createHarness(adapter);
    const firstSnapshot = await capture(first);
    const prepared = await prepare(first, plan(firstSnapshot.snapshotId));
    await first.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_restart_01',
      previewId: prepared.previewId,
    });
    adapter.failRebind = false;
    adapter.calls.length = 0;

    const restarted = createHarness(adapter);
    const restartedSnapshot = await capture(restarted);
    expect(restartedSnapshot.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'orphan-binding-marker' }),
      { code: 'installation-recovery-required' },
    ]));
    expect(restartedSnapshot.installation).toMatchObject({
      installationId,
      revision: 1,
      packages: [{ packageId }],
    });
    expect(adapter.calls).toEqual([]);

    await apply(
      restarted,
      plan(restartedSnapshot.snapshotId),
      'action_apply_restart_recovery_01',
    );

    expect(adapter.state.bindings.additional).toEqual([
      `DaoYuan Workshop · ${installationId}`,
    ]);
    expect(managedLedger(adapter)).toMatchObject({
      installationId,
      revision: 2,
      packages: [{ packageId }],
    });
    expect(reportedOperations()).toContain('prepared apply');
  });

  it('does not restore a preparation that was cancelled while verification was pending', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const verificationStarted = deferred<void>();
    const verification = deferred<WorkshopDymodVerifiedTransport>();
    harness.verify.mockImplementationOnce(() => {
      verificationStarted.resolve();
      return verification.promise;
    });
    const pendingPrepare = harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_slow_cancel_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    await verificationStarted.promise;

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_slow_prepare_01',
    });
    verification.resolve(verifiedTransportFor(
      selectedPlan,
      [artifactTransfer(selectedPlan)],
    ));
    await pendingPrepare;

    expect(harness.emitted).toContainEqual(expect.objectContaining({
      type: 'failure',
      actionId: 'action_prepare_slow_cancel_01',
      code: 'cancelled',
      partial: false,
    }));
    expect(harness.emitted).not.toContainEqual(expect.objectContaining({
      type: 'prepared',
      actionId: 'action_prepare_slow_cancel_01',
    }));
    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_cancelled_prepare_01',
      previewId: 'preview_cancelled_prepare_01',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

  it('rejects apply admission immediately while an older action is still queued', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);
    const verificationStarted = deferred<void>();
    const verification = deferred<WorkshopDymodVerifiedTransport>();
    harness.verify.mockImplementationOnce(() => {
      verificationStarted.resolve();
      return verification.promise;
    });
    const pendingPrepare = harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_blocks_apply_01',
      plan: selectedPlan,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(selectedPlan)],
    });
    await verificationStarted.promise;

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_blocked_admission_01',
      previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_apply_blocked_admission_01',
      code: 'busy',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_blocking_prepare_01',
    });
    verification.resolve(verifiedTransportFor(
      selectedPlan,
      [artifactTransfer(selectedPlan)],
    ));
    await pendingPrepare;
  });

  it('admits one writer and never treats an in-flight write as cancelled', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    const prepared = await prepare(harness, selectedPlan);
    const writeStarted = deferred<void>();
    const releaseWrite = deferred<void>();
    const replaceWorldbook = adapter.replaceWorldbook.bind(adapter);
    adapter.replaceWorldbook = async (...args) => {
      writeStarted.resolve();
      await releaseWrite.promise;
      await replaceWorldbook(...args);
    };
    const pendingApply = harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_single_writer_01',
      previewId: prepared.previewId,
    });
    await writeStarted.promise;

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_single_writer_02',
      previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_apply_single_writer_02',
      code: 'busy',
      partial: false,
    });
    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_inflight_write_01',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      actionId: 'action_cancel_inflight_write_01',
      code: 'busy',
      partial: false,
    });
    // Installation maintenance shares the one writer.
    for (const message of [
      { type: 'inspect-installations', actionId: 'action_inspect_inflight_01' },
      {
        type: 'apply-maintenance',
        actionId: 'action_maintain_inflight_01',
        previewId: 'preview_maintain_0001',
        planHash: 'f'.repeat(64),
      },
    ] as const) {
      await harness.send({ ...frameBase(), ...message });
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        actionId: message.actionId,
        code: 'busy',
        partial: false,
      });
    }

    releaseWrite.resolve();
    await pendingApply;
    expect(harness.emitted).toContainEqual(expect.objectContaining({
      type: 'result',
      actionId: 'action_apply_single_writer_01',
      partial: false,
    }));
    expect(adapter.calls.filter((call) => call.startsWith('worldbook:')))
      .toHaveLength(1);
  });

  it('returns the matching terminal before invalidating a role-switched session', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    const prepared = await prepare(harness, selectedPlan);
    const finalCaptureStarted = deferred<void>();
    const releaseFinalCapture = deferred<void>();
    const scanOwnership = adapter.scanOwnership.bind(adapter);
    let scanCount = 0;
    adapter.scanOwnership = async () => {
      scanCount += 1;
      if (scanCount === 2) {
        finalCaptureStarted.resolve();
        await releaseFinalCapture.promise;
      }
      return scanOwnership();
    };
    const actionId = 'action_apply_role_switch_final_capture_01';
    const pendingApply = harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId,
      previewId: prepared.previewId,
    });
    await finalCaptureStarted.promise;
    adapter.state = {
      ...adapter.state,
      characterId: 'other-character.png',
    };

    await harness.controller.handleCharacterChange(
      (event) => harness.emitted.push(event),
    );
    expect(harness.emitted.some(({ type }) => type === 'session-invalidated'))
      .toBe(false);
    releaseFinalCapture.resolve();
    await pendingApply;

    const failureIndex = harness.emitted.findIndex((event) => (
      event.type === 'failure' && event.actionId === actionId
    ));
    const invalidationIndex = harness.emitted.findIndex(
      ({ type }) => type === 'session-invalidated',
    );
    expect(harness.emitted[failureIndex]).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
    });
    expect(invalidationIndex).toBeGreaterThan(failureIndex);
  });

  it('ends a prepared apply without a report when its session closes before any write', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    // The session closes while the apply's preflight read is running.
    adapter.beforeOwnershipScan = () => {
      adapter.beforeOwnershipScan = null;
      harness.controller.invalidate();
    };
    const actionId = 'action_apply_closed_before_write_01';

    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId, previewId: prepared.previewId });

    expect(harness.emitted.find((event) => event.type === 'failure' && event.actionId === actionId))
      .toMatchObject({ code: 'session-invalid', partial: false });
    expect(adapter.calls).toEqual([]);
    // An apply that wrote nothing and ended with its session is not a host failure.
    expect(failureReports).toEqual([]);
  });

  it('cancels a prepared plan before the first Tavern mutation', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));

    await harness.send({
      ...frameBase(),
      type: 'cancel',
      actionId: 'action_cancel_000001',
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'cancelled',
      partial: false,
    });
    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_cancel_01',
      previewId: prepared.previewId,
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

});

const scriptEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ad0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ad1',
] as const;
const managedScriptIds = [
  '123e4567-e89b-42d3-a456-426614174030',
  '123e4567-e89b-42d3-a456-426614174031',
  '123e4567-e89b-42d3-a456-426614174032',
] as const;
const managedWorldbookName = `DaoYuan Workshop · ${installationId}`;

/** A native script exactly as Tavern Helper stores it. */
function nativeScript(
  id: string,
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    type: 'script',
    enabled: true,
    name: 'Player notes',
    id,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
    ...overrides,
  };
}

function signedScript(index: 0 | 1, version: string) {
  return {
    name: `Status panel ${index}`,
    enabled: true,
    content: `globalThis.statusPanel = '${version}-${index}';`,
    info: `Status panel ${version}`,
    button: { enabled: true, buttons: [{ name: `Refresh ${version}`, visible: true }] },
    data: { version, layout: { columns: index + 1 } },
    export_with: { data: true, button: true },
  };
}

function signedNativeScript(index: 0 | 1, version: string, id: string, enabled = true) {
  return { type: 'script', id, ...signedScript(index, version), enabled };
}

type ScriptPlanEntry = Readonly<{
  index: 0 | 1;
  enabled?: boolean;
  bodyMode?: 'preserve-current' | 'restore-signed';
}>;

function scriptPlan(
  snapshotId: string,
  scripts: readonly ScriptPlanEntry[],
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    worldbook = false,
    regex = false,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    worldbook?: boolean;
    regex?: boolean;
  }> = {},
): WorkshopTavernApplyPlanV2 {
  const snapshot = capturedSnapshot(snapshotId);
  const selectedRelease: WorkshopTavernReleaseIdentityV1 = {
    packageId,
    version,
    artifact: {
      sha256,
      byteLength: 4,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    releaseDocumentSha256: documentSha256,
  };
  const sourceSelection = capturedComponentSelection(snapshot);
  const restoresSigned = worldbook || regex || scripts.some(
    ({ bodyMode = 'restore-signed' }) => bodyMode === 'restore-signed',
  );
  const selectedPlan = currentPlan({
    kind: 'source-target',
    snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 },
    evidence: restoresSigned ? [selectedRelease] : [],
    source: {
      componentSelection: sourceSelection,
      packages: capturedSourcePackages(snapshot),
      cardRegexes: [],
      primaryWorldbooks: [],
    },
    target: {
      componentSelection: sourceSelection ?? {
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'c'.repeat(64)}`,
        selectedComponentIds: [],
      },
      packages: [{
        release: planRelease(selectedRelease),
        installationOwnership: 'manual',
        entries: [
          ...(worldbook
            ? [{ entryId, kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } }]
            : []),
          ...(regex
            ? [{ entryId: managedRegexEntryIds[0], kind: 'regex', enabled: true, body: { mode: 'restore-signed' } }]
            : []),
          ...scripts.map(({ index, enabled = true, bodyMode = 'restore-signed' }) => ({
            entryId: scriptEntryIds[index],
            kind: 'script',
            enabled,
            body: { mode: bodyMode },
          })),
        ],
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
  const release = selectedPlan.target.packages[0]!.release;
  if (worldbook) {
    registerSignedEntry(release, entryId, {
      entryId,
      kind: 'worldbook',
      defaultEnabled: true,
      content: { displayName: '示例世界书', images: [], worldbook: signedWorldbook() },
    });
  }
  if (regex) {
    registerSignedEntry(release, managedRegexEntryIds[0], {
      entryId: managedRegexEntryIds[0],
      kind: 'regex',
      defaultEnabled: true,
      content: signedRegex(0, version),
    });
  }
  for (const { index } of scripts) {
    registerSignedEntry(release, scriptEntryIds[index], {
      entryId: scriptEntryIds[index],
      kind: 'script',
      defaultEnabled: true,
      content: signedScript(index, version),
    });
  }
  return selectedPlan;
}

/** Controller → adapter → real owner bridge → Tavern Helper host fixture. */
function scriptHarness(options: TavernHelperHostFixtureOptions = {}) {
  const adapter = new FakeAdapter();
  const host = createTavernHelperHostFixture({ avatar: adapter.state.characterId, ...options });
  adapter.scriptHost = createSillyTavernWorkshopAdapter(
    createWorkshopTavernOwnerBridge(host.window),
  );
  let nextScriptId = 0;
  const harness = createHarness(adapter, {
    createScriptId: () => managedScriptIds[nextScriptId++ % managedScriptIds.length]!,
  });
  return { adapter, host, harness };
}

function storedScripts(host: ReturnType<typeof createTavernHelperHostFixture>): unknown[] {
  const extension = host.server.read().data.extensions.tavern_helper as { scripts: unknown[] };
  return extension.scripts;
}

function editCharacterScripts(
  host: ReturnType<typeof createTavernHelperHostFixture>,
  edit: (trees: Record<string, unknown>[]) => void,
): void {
  const trees = host.helper.characterTrees() as unknown as Record<string, unknown>[];
  edit(trees);
  // Helper's script panel writes through the same collection setter.
  (host.window as unknown as Record<string, (...args: unknown[]) => void>)
    .replaceScriptTrees!(trees, { type: 'character' });
}

describe('Workshop Tavern controller character scripts', () => {
  const unrelatedId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const foldedId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5f';
  const unrelated = nativeScript(unrelatedId, {
    data: { notes: ['keep'] },
    // A field this Helper build does not know; the write keeps it as stored.
    future_field: { keep: true },
  });
  const folder = {
    type: 'folder',
    enabled: true,
    name: 'Tools',
    id: 'folder-tools',
    icon: 'fa-solid fa-folder',
    color: '#e18a24',
    scripts: [nativeScript(foldedId, { name: 'Folded tool' })],
  };
  const unrelatedSettings = { scripts: [unrelated, folder], variables: { affection: 3 } };
  // Helper's own next save stores what its schema keeps.
  const { future_field: _futureField, ...helperSavedUnrelated } = unrelated;

  afterEach(() => { vi.restoreAllMocks(); });

  it('retains valid scripts and applies unrelated content while accounting for one invalid item', async () => {
    const raw = [nativeScript(unrelatedId), nativeScript('broken', { name: 'Broken tool', enabled: 'yes' }), nativeScript(foldedId)];
    const { host, harness } = scriptHarness({ tavernHelper: { scripts: raw } });
    const snapshot = await capture(harness);
    expect(snapshot.coverage.characterScripts).toBe(true);
    expect(snapshot.scripts.map(({ script }) => script.id)).toEqual([unrelatedId, foldedId]);
    expect(snapshot.diagnostics).toContainEqual({ code: 'third-party-scripts-unreadable', position: 2,
      id: 'broken', name: 'Broken tool', enabled: null });
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-with-unparseable-script');
    expect(storedScripts(host)).toEqual(raw);
  });

  it('keeps an unrepresentable ID from breaking a v6 snapshot', async () => {
    const { harness } = scriptHarness({ tavernHelper: { scripts: [
      nativeScript(unrelatedId), nativeScript('bad\ud800'),
    ] } });
    const snapshot = await capture(harness);
    expect(snapshot.scripts.map(({ script }) => script.id)).toEqual([unrelatedId]);
    expect(snapshot.diagnostics).toContainEqual(expect.objectContaining({
      code: 'third-party-scripts-unreadable', position: 2, id: null,
    }));
  });

  it('installs a mixed package, persisting scripts before Helper runs them', async () => {
    const { adapter, host, harness } = scriptHarness({
      tavernHelper: unrelatedSettings,
      globalScripts: [nativeScript(managedScriptIds[0], { name: 'Global helper' })],
    });
    const initial = await capture(harness);
    expect(initial.coverage).toMatchObject({ characterScripts: true, scriptExecution: true });
    expect(initial.environment.scriptExecution).toEqual({ characterEnabled: true });
    expect(initial.scripts).toEqual([
      expect.objectContaining({ managed: null, script: expect.objectContaining({ id: unrelatedId }) }),
    ]);
    const runningAtWrite: unknown[] = [];
    host.server.afterMerge = () => { runningAtWrite.push(host.helper.runningScripts()); };

    const result = await apply(
      harness,
      scriptPlan(initial.snapshotId, [{ index: 0 }, { index: 1, enabled: false }], {
        worldbook: true,
        regex: true,
      }),
      'action_scripts_install_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(adapter.calls).toEqual([
      'regex', 'scripts', `worldbook:${managedWorldbookName}`, 'rebind',
    ]);
    // The global script holds the first candidate, so Helper would rewrite it.
    const [installedId, disabledId] = [managedScriptIds[1], managedScriptIds[2]];
    expect(host.merges).toEqual([{
      avatar: host.avatar,
      data: { extensions: { tavern_helper: { scripts: [
        unrelated,
        folder,
        signedNativeScript(0, '1.0.0', installedId),
        signedNativeScript(1, '1.0.0', disabledId, false),
      ] } } },
    }]);
    // Persisted and read back before Helper's store received anything.
    expect(runningAtWrite).toEqual([[
      { id: foldedId, content: 'console.info("notes");' },
      { id: unrelatedId, content: 'console.info("notes");' },
    ].sort((left, right) => left.id.localeCompare(right.id))]);
    expect(host.helper.runningScripts().map(({ id }) => id)).toContain(installedId);
    expect(host.helper.runningScripts().map(({ id }) => id)).not.toContain(disabledId);
    await host.helper.settle();
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({
      variables: { affection: 3 },
    });
    expect(managedLedger(adapter).packages[0]!.entries).toEqual(expect.arrayContaining([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: installedId },
      { entryId: scriptEntryIds[1], kind: 'script', scriptId: disabledId },
    ]));

    const installed = await capture(harness);
    expect(installed.scripts.map(({ managed, script }) => [script.id, managed?.entryId ?? null]))
      .toEqual([
        [unrelatedId, null],
        [installedId, scriptEntryIds[0]],
        [disabledId, scriptEntryIds[1]],
      ]);
  });

  it('switches an original card script without adopting it or changing its body', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: { ...unrelatedSettings, scripts: [helperSavedUnrelated, folder] } });
    for (const enabled of [false, true]) {
      const snapshot = await capture(harness);
      const source = snapshot.scripts.find(({ script }) => script.id === unrelatedId)!;
      const selection = capturedComponentSelection(snapshot);
      const selectedPlan = currentPlan({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
        source: { componentSelection: selection, packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: [{ sourceId: source.sourceId, enabled: source.script.enabled }] },
        target: { componentSelection: selection, packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: [{ sourceId: source.sourceId, enabled }] },
      });
      await apply(harness, selectedPlan, `action_card_script_${enabled ? 'on' : 'off'}`);
      expect(storedScripts(host)).toEqual([{ ...helperSavedUnrelated, enabled }, folder]);
      expect(managedLedger(adapter).packages).toEqual([]);
    }
  });

  it('changes a same-release switch with preserve-current, keeping code and data', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_switch_01');
    const id = managedScriptIds[0];
    host.helper.replaceScriptData(id, { visits: 2 });
    host.helper.replaceScriptButtons(id, [{ name: 'Visited', visible: true }]);
    await host.helper.settle();

    const installed = await capture(harness);
    const result = await apply(
      harness,
      scriptPlan(installed.snapshotId, [{ index: 0, enabled: false, bodyMode: 'preserve-current' }]),
      'action_scripts_switch_02',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(storedScripts(host).at(-1)).toEqual({
      ...signedNativeScript(0, '1.0.0', id, false),
      button: { enabled: true, buttons: [{ name: 'Visited', visible: true }] },
      data: { visits: 2 },
    });
    expect(storedScripts(host).slice(0, 2)).toEqual([helperSavedUnrelated, folder]);
    expect(host.helper.runningScripts().map(({ id: running }) => running)).not.toContain(id);
  });

  it('replaces code, buttons and data on upgrade, downgrade and explicit restore', async () => {
    const { host, harness } = scriptHarness();
    const id = managedScriptIds[0];
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_01');
    host.helper.replaceScriptData(id, { visits: 7 });
    await host.helper.settle();

    const upgradeSnapshot = await capture(harness);
    await apply(harness, scriptPlan(upgradeSnapshot.snapshotId, [{ index: 0 }], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    }), 'action_scripts_upgrade_02');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.1.0', id)]);
    expect(host.helper.runningScripts()).toEqual([
      { id, content: signedScript(0, '1.1.0').content },
    ]);

    const downgradeSnapshot = await capture(harness);
    expect(downgradeSnapshot.scripts[0]?.managed).toMatchObject({ version: '1.1.0', scriptId: id });
    await apply(harness, scriptPlan(downgradeSnapshot.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_03');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', id)]);

    editCharacterScripts(host, (trees) => { trees[0]!.content = 'globalThis.statusPanel = "edited";'; });
    await host.helper.settle();
    const editedSnapshot = await capture(harness);
    expect(editedSnapshot.scripts[0]?.script.content).toBe('globalThis.statusPanel = "edited";');
    await apply(harness, scriptPlan(editedSnapshot.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_04');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', id)]);
    expect(host.helper.runningScripts()).toEqual([
      { id, content: signedScript(0, '1.0.0').content },
    ]);
  });

  it('uninstalls only managed scripts', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }, { index: 1 }]), 'action_scripts_remove_01');
    expect(storedScripts(host)).toHaveLength(4);

    const installed = await capture(harness);
    const result = await apply(harness, removalPlan(installed.snapshotId, [packageId]), 'action_scripts_remove_02');

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(host.merges.at(-1)).toEqual({
      avatar: host.avatar,
      data: { extensions: { tavern_helper: { scripts: [helperSavedUnrelated, folder] } } },
    });
    expect(host.helper.runningScripts().map(({ id }) => id).sort())
      .toEqual([foldedId, unrelatedId].sort());
  });

  it('never adopts a foreign script with the same name, code or ID', async () => {
    const foreign = signedNativeScript(0, '1.0.0', managedScriptIds[0]);
    const { adapter, host, harness } = scriptHarness({ tavernHelper: { scripts: [foreign] } });
    const initial = await capture(harness);
    expect(initial.scripts).toEqual([expect.objectContaining({ managed: null })]);

    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_foreign_01');

    expect(storedScripts(host)).toEqual([
      foreign,
      signedNativeScript(0, '1.0.0', managedScriptIds[1]),
    ]);
    expect(managedLedger(adapter).packages[0]!.entries).toEqual([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: managedScriptIds[1] },
    ]);
    const removed = await capture(harness);
    expect(removed.scripts.map(({ managed }) => managed?.scriptId ?? null))
      .toEqual([null, managedScriptIds[1]]);
    await apply(harness, removalPlan(removed.snapshotId, [packageId]), 'action_scripts_foreign_02');
    expect(storedScripts(host)).toEqual([foreign]);
  });

  it('treats an ID Helper rewrote as drift, never adopting or deleting the replacement', async () => {
    const { adapter, host, harness } = scriptHarness();
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_rewrite_01');
    // A global script with the same ID arrives; Helper renames the character copy.
    host.helper.addGlobalScript(nativeScript(managedScriptIds[0], { name: 'Imported global' }));
    host.helper.reloadCharacter();
    await host.helper.settle();
    const [rewritten] = storedScripts(host) as Record<string, unknown>[];
    expect(rewritten?.id).not.toBe(managedScriptIds[0]);

    const drifted = await capture(harness);
    expect(drifted.diagnostics).toContainEqual({ code: 'installation-recovery-required' });
    expect(drifted.scripts).toEqual([expect.objectContaining({ managed: null })]);

    const result = await apply(harness, scriptPlan(drifted.snapshotId, [{ index: 0 }]), 'action_scripts_rewrite_02');

    expect(result).toMatchObject({ type: 'result', partial: false });
    // The rewritten copy stays local; the restored entry gets a free ID.
    expect(storedScripts(host)).toEqual([
      rewritten,
      signedNativeScript(0, '1.0.0', managedScriptIds[1]),
    ]);
    expect(managedLedger(adapter).packages[0]!.entries).toEqual([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: managedScriptIds[1] },
    ]);
  });

  it.each(['http-error', 'ignore'] as const)(
    'never activates scripts whose persistence is unconfirmed (%s)',
    async (outcome) => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
      const initial = await capture(harness);
      const runningBefore = host.helper.runningScripts();
      const treesBefore = host.helper.characterTrees();
      host.server.nextMerge = outcome;

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: 'action_scripts_unconfirmed_01',
        previewId: (await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }], {
          worldbook: true,
        }))).previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-write',
          field: 'character-scripts',
          reason: outcome === 'http-error' ? 'host-http-error' : 'readback-mismatch',
        },
        evidence: {
          persistence: {
            writes: [{ target: 'character-scripts', outcome: 'unknown' }],
          },
        },
      });
      expect(adapter.calls).toEqual(['scripts']);
      expect(host.context.getOneCharacter).not.toHaveBeenCalled();
      expect(host.helper.runningScripts()).toEqual(runningBefore);
      expect(host.helper.characterTrees()).toEqual(treesBefore);
    },
  );

  it.each(['during editor refresh', 'after the host write'] as const)(
    'accepts script startup changes to data and buttons %s', async (phase) => {
      const { adapter, host, harness } = scriptHarness();
      const initial = await capture(harness);
      const id = managedScriptIds[0];
      let release: (() => void) | null = null;
      const startScript = () => {
        // The new iframe starts, rewrites its own state and Helper's save is still in flight.
        release = host.helper.holdSaves();
        host.helper.replaceScriptData(id, { started: true });
        host.helper.replaceScriptButtons(id, [{ name: 'Started', visible: false }]);
      };
      if (phase === 'during editor refresh') {
        host.context.selectCharacterById.mockImplementation(async () => { startScript(); });
      } else {
        adapter.afterScriptMutation = startScript;
      }

      const result = await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_startup_01');
      release!();
      await host.helper.settle();

      expect(result).toMatchObject({ type: 'result', partial: false });
      expect(storedScripts(host)).toEqual([{
        ...signedNativeScript(0, '1.0.0', id),
        button: { enabled: true, buttons: [{ name: 'Started', visible: false }] },
        data: { started: true },
      }]);
    },
  );

  it('refuses to write over an unsaved Helper change and reports it as stale', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    host.helper.replaceScriptData(unrelatedId, { notes: ['unsaved'] });
    await Promise.resolve();
    await Promise.resolve();

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_scripts_unsaved_01',
      previewId: prepared.previewId,
    });
    release();
    await host.helper.settle();

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(adapter.calls).toEqual(['scripts']);
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, data: { notes: ['unsaved'] } });
  });

  it('refuses a script write over a switch Helper has not saved, naming the difference only in its report', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    host.helper.setEnabled(unrelatedId, false);
    await Promise.resolve();
    await Promise.resolve();

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_scripts_unsynchronized_01',
      previewId: prepared.previewId,
    });
    const terminal = harness.emitted.at(-1);
    release();
    await host.helper.settle();

    expect(terminal).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
    });
    expect(JSON.stringify(terminal)).not.toContain('script-synchronization');
    expect(failureReports.at(-1)?.error).toMatchObject({
      evidence: {
        kind: 'script-synchronization',
        loaded: 'compared',
        storedItemCount: 2,
        loadedItemCount: 2,
        differingItemCount: 1,
        differences: ['enabled'],
        helperSavesCurrentCard: true,
      },
    });
    // Nothing was written: Helper's own save keeps the user's switch.
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, enabled: false });
  });

  /** Applies a prepared script plan and returns its terminal and the failure it reported. */
  async function applyPrepared(harness: ReturnType<typeof createHarness>, previewId: string, actionId: string) {
    await harness.send({ ...frameBase(), type: 'apply-prepared', actionId, previewId });
    return { terminal: harness.emitted.at(-1), reported: failureReports.at(-1)?.error };
  }
  const unsynchronized = {
    type: 'failure',
    partial: false,
    diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
  };

  it('refuses a script write when Helper cannot load the scripts SillyTavern holds', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    (host.context.characters[0] as unknown as { data: { extensions: Record<string, unknown> } })
      .data.extensions.tavern_helper = { scripts: 'none' };

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_unreadable_01');

    expect(terminal).toMatchObject(unsynchronized);
    expect(reported).toMatchObject({
      message: expect.stringContaining('unreadable'),
      evidence: { kind: 'script-synchronization', loaded: 'invalid', storedItemCount: 2 },
    });
    expect(host.merges).toEqual([]);
  });

  it('refuses a script write without evidence from an owner bridge that predates it', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const bridge = createWorkshopTavernOwnerBridge(host.window) as Record<string, unknown>;
    const captureScripts = bridge.captureWorkshopCharacterScripts as (options?: unknown) => Promise<Record<string, unknown>>;
    adapter.scriptHost = createSillyTavernWorkshopAdapter({
      ...bridge,
      captureWorkshopCharacterScripts: async (options?: unknown) => {
        const { synchronization: _synchronization, ...earlier } = await captureScripts(options);
        return earlier;
      },
    } as never);
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    host.helper.setEnabled(unrelatedId, false);
    await Promise.resolve();
    await Promise.resolve();

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_no_evidence_01');
    release();
    await host.helper.settle();

    expect(terminal).toMatchObject(unsynchronized);
    expect(reported).toMatchObject({ reason: 'character-scripts-unsynchronized', evidence: undefined });
    expect(host.merges).toEqual([]);
  });

  const namesakeRefusal = {
    field: 'character-scripts',
    reason: 'character-scripts-namesake',
  };

  it('refuses to prepare a script change that Helper 4.9 could save into a namesake', async () => {
    const { host, harness } = scriptHarness({
      tavernHelper: unrelatedSettings,
      helperVersion: '4.9.3',
      otherCharacters: [{ name: 'Character', avatar: 'character-namesake.png' }],
    });
    const initial = await capture(harness);
    const selected = scriptPlan(initial.snapshotId, [{ index: 0 }]);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_scripts_namesake_01',
      plan: selected,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: selected.evidence.map((release) => ({
        release: clone(release),
        releaseDocumentBytes: new Uint8Array([1, 2, 3]),
        artifactBytes: new Uint8Array([4, 5, 6, 7]),
      })),
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { stage: 'target-materialization', ...namesakeRefusal },
    });
    expect(host.merges).toEqual([]);
  });

  it('refuses before any write when a namesake appears after preparation', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings, helperVersion: '4.9.3' });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const characters = host.context.characters as unknown as Record<string, unknown>[];
    characters.push({ ...characters[0], avatar: 'character-namesake.png' });

    const { terminal } = await applyPrepared(harness, prepared.previewId, 'action_scripts_namesake_02');

    expect(terminal).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { stage: 'apply-preflight', ...namesakeRefusal },
    });
    expect(adapter.calls).toEqual([]);
    expect(host.merges).toEqual([]);
  });

  it('reports a switch Helper 4.10 saved into another file as never reaching the card', async () => {
    // The card's display name is "Character"; Helper 4.10 saves to "Character.png".
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings, helperVersion: '4.10.0' });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    host.helper.setEnabled(unrelatedId, false);
    await host.helper.settle();

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_save_target_01');

    expect(terminal).toMatchObject(unsynchronized);
    expect(reported).toMatchObject({
      evidence: { kind: 'script-synchronization', differences: ['enabled'], helperSavesCurrentCard: false },
    });
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, enabled: true });
  });

  it.each([
    ['an undefined value', { notes: ['keep'], pending: undefined }],
    ['a non-finite number', { notes: ['keep'], ratio: Number.NaN }],
  ])('installs scripts beside a running script that keeps %s JSON cannot store', async (_case, data) => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    // Helper's save lands; only the loaded card still holds the value.
    host.helper.replaceScriptData(unrelatedId, data);
    await host.helper.settle();
    const initial = await capture(harness);

    const result = await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_json_01');

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(storedScripts(host).map(tree => (tree as { id: string }).id))
      .toEqual([unrelatedId, folder.id, managedScriptIds[0]]);
  });

  it('records Helper\'s character switch without changing it', async () => {
    const { host, harness } = scriptHarness({ characterScriptsEnabled: false });
    const initial = await capture(harness);
    expect(initial.environment.scriptExecution).toEqual({ characterEnabled: false });

    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_switch_off_01');

    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', managedScriptIds[0])]);
    expect(host.helper.runningScripts()).toEqual([]);
    expect(host.context.extensionSettings).toEqual({
      tavern_helper: { script: { enabled: { global: true, presets: [], characters: [] } } },
    });
  });

  it('rejects a script plan before any write when the host cannot install scripts', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initial = await capture(harness);
    expect(initial.coverage).toMatchObject({ characterScripts: false });

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_scripts_unsupported_01',
      plan: scriptPlan(initial.snapshotId, [{ index: 0 }]),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(scriptPlan(initial.snapshotId, [{ index: 0 }]))],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { field: 'character-scripts', reason: 'target-scripts-not-writable' },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });
});
