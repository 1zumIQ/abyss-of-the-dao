import {
  decodeWorkshopTavernSnapshotBytesV1,
  projectWorkshopTavernRegexObservableV1,
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernApplyPlanSchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { describe, expect, it, vi } from 'vitest';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookProjection,
  WorkshopTavernWorldbookEnabledChange,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  decodeWorkshopTavernLedgerEntry,
  inspectWorkshopTavernComponentSelectionEntry,
  type WorkshopTavernHostWorldbookEntryV1,
} from '../domain';
import {
  WorkshopTavernController,
  readWorkshopTavernRuntimeEntities,
} from './controller';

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
const uncontrolledRegexId = '123e4567-e89b-42d3-a456-426614174001';
const managedRegexIds = [
  '123e4567-e89b-42d3-a456-426614174020',
  '123e4567-e89b-42d3-a456-426614174021',
] as const;
const managedRegexEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ac1',
] as const;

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
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
}

function regexContent(regex: WorkshopTavernObservedRegexV1) {
  const observable = projectWorkshopTavernRegexObservableV1(regex);
  if (observable.kind !== 'regex') throw new TypeError('Expected Regex content');
  return observable.content;
}

function clone<Value>(value: Value): Value {
  return structuredClone(value);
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
): Omit<WorkshopTavernHostWorldbookEntryV1, 'uid'> {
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
  };
}

class FakeAdapter implements WorkshopTavernAdapter {
  sessionIndex: string | number = 1;
  state: Omit<
    CapturedWorkshopTavernState,
    'worldbookNames' | 'ownershipWorldbooks' | 'worldbooks'
  > & Readonly<{
    worldbooks: readonly (Omit<
      WorkshopTavernWorldbookProjection,
      'rawFingerprint'
    > & Readonly<{ rawFingerprint?: string }>)[];
  }> = {
    characterId: 'character-avatar.png',
    cardName: 'Character',
    bindings: { primary: null, additional: [] },
    worldbooks: [],
    regexes: [],
    externalRegexes: [],
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [],
    },
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
    },
  };

  readonly calls: string[] = [];
  failRebind = false;
  failGlobalRegex = false;
  scanError: unknown = null;
  beforeRegexMutation: (() => void) | null = null;
  beforeWorldbookSwitch: (() => void) | null = null;
  beforeWorldbookReplacement: (() => void) | null = null;
  beforeRebind: (() => void) | null = null;

  async getCurrentCharacterId(): Promise<string> {
    return this.state.characterId;
  }

  async scanOwnership(): Promise<WorkshopTavernOwnershipScan> {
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

  async readCurrentCharacterBindings(): Promise<WorkshopTavernCharacterBindings> {
    return clone(this.state.bindings);
  }

  async readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection> {
    const worldbook = this.state.worldbooks.find(
      (candidate) => candidate.name === name,
    );
    if (!worldbook) throw new Error('Fixture Worldbook is unavailable');
    return clone({
      ...worldbook,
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
    };
  }

  async readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
    return (await this.captureCharacterRegexes()).regexes;
  }

  async readGlobalRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
    if (this.failGlobalRegex) throw new Error('fixture global Regex failure');
    return clone(this.state.externalRegexes
      .filter(({ scope }) => scope === 'global')
      .map(({ regex }) => regex));
  }

  async readPresetRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
    return clone(this.state.externalRegexes
      .filter(({ scope }) => scope === 'preset')
      .map(({ regex }) => regex));
  }

  async readEnvironment() {
    return clone({
      environment: this.state.environment,
      coverage: {
        runtime: this.state.coverage.runtime,
        extensions: this.state.coverage.extensions,
      },
    });
  }

  async mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
  ): Promise<void> {
    this.calls.push('regex');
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
        || candidate.scriptName === expected.scriptName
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
        || candidate.scriptName === locator.scriptName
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
  ): Promise<void> {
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
  }

  async replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntryV1[],
  ): Promise<void> {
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

function createHarness(adapter = new FakeAdapter()) {
  let nextId = 0;
  const verify = vi.fn(async () => undefined);
  const onApplySucceeded = vi.fn(async () => undefined);
  const controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++nextId).padStart(8, '0')}`,
    createInstallationId: () => installationId,
    onApplySucceeded,
  });
  const emitted: WorkshopTavernHostMessage[] = [];
  const send = async (message: WorkshopTavernFrameMessage) => {
    await controller.handle(message, (event) => emitted.push(event));
  };
  return {
    adapter,
    controller,
    emitted,
    send,
    verify,
    onApplySucceeded,
  };
}

function frameBase() {
  return {
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
  } as const;
}

function plan(
  snapshotId: string,
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
    enabled = true,
    installed = true,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
    enabled?: boolean;
    installed?: boolean;
  }> = {},
): WorkshopTavernApplyPlanV1 {
  if (!installed) {
    return {
      snapshotId,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256,
      },
      componentSelection: {
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'c'.repeat(64)}`,
        selectedComponentIds: [],
      },
      packages: [],
      worldbookEntries: [],
      regexes: [],
      builtinRegexChanges: [],
      primarySwitches: [],
    };
  }
  return {
    snapshotId,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    componentSelection: {
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      selectedComponentIds: [],
    },
    packages: [{
      release: {
        packageId,
        version,
        artifact: {
          sha256,
          byteLength: 4,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256: documentSha256,
      },
      entries: [{
        entryId,
        kind: 'worldbook',
        enabled,
        displayName: '示例世界书',
        images: [],
      }],
    }],
    worldbookEntries: [{
      identity: {
        packageId,
        version,
        artifactSha256: sha256,
        entryId,
        kind: 'worldbook',
      },
      entry: entry({ version, sha256, enabled }),
    }],
    regexes: [],
    builtinRegexChanges: [],
    primarySwitches: [],
  };
}

function managedRegexPlan(
  snapshotId: string,
  order: readonly (0 | 1)[],
  {
    version = '1.0.0',
    sha256 = artifactSha256,
    documentSha256 = releaseDocumentSha256,
  }: Readonly<{
    version?: string;
    sha256?: string;
    documentSha256?: string;
  }> = {},
): WorkshopTavernApplyPlanV1 {
  const targets = order.map((index) => {
    const baseRegex: Partial<WorkshopTavernObservedRegexV1> = {
      ...builtinRegex(index, `managed-${version}-${index}`),
    };
    delete baseRegex.substituteRegex;
    const regex = {
      ...baseRegex,
      id: managedRegexIds[index],
      scriptName: `[MOD][Managed Regex ${index}][${version}]`
        + `[${packageId}#${sha256.slice(0, 16)}]`
        + `[${managedRegexEntryIds[index]}]`,
    };
    return {
      identity: {
        packageId,
        version,
        artifactSha256: sha256,
        entryId: managedRegexEntryIds[index],
        kind: 'regex' as const,
      },
      regex,
    };
  });
  return workshopTavernApplyPlanSchemaV1.parse({
    snapshotId,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    componentSelection: {
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      selectedComponentIds: [],
    },
    packages: [{
      release: {
        packageId,
        version,
        artifact: {
          sha256,
          byteLength: 4,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256: documentSha256,
      },
      entries: order.map((index) => ({
        entryId: managedRegexEntryIds[index],
        kind: 'regex' as const,
        enabled: true,
        regexId: managedRegexIds[index],
      })),
    }],
    worldbookEntries: [],
    regexes: targets,
    builtinRegexChanges: [],
    primarySwitches: [],
  });
}

function artifactTransfer(
  selectedPlan: WorkshopTavernApplyPlanV1,
): WorkshopTavernArtifactTransferV1 {
  return {
    release: {
      ...selectedPlan.packages[0].release,
      signingKeyId: 'test-signing-key',
    },
    releaseDocumentBytes: new Uint8Array([1, 2, 3]),
    artifactBytes: new Uint8Array([4, 5, 6, 7]),
  };
}

function characterPlan(
  snapshotId: string,
  displayName = '林雪',
): WorkshopTavernApplyPlanV1 {
  const selectedPlan = plan(snapshotId);
  selectedPlan.packages[0].entries[0] = {
    entryId,
    kind: 'character',
    enabled: true,
    displayName,
    images: [{ url: imageUrl, theme: 'default', tags: [] }],
  };
  selectedPlan.worldbookEntries[0] = {
    ...selectedPlan.worldbookEntries[0],
    identity: {
      ...selectedPlan.worldbookEntries[0].identity,
      kind: 'character',
    },
  };
  return selectedPlan;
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
  return decodeWorkshopTavernSnapshotBytesV1(event.snapshotBytes);
}

type BuiltinRegexImplementation = NonNullable<WorkshopTavernApplyPlanV1[
  'builtinRegexChanges'
][number]['implementation']>;

function implementationChanges(
  snapshot: Awaited<ReturnType<typeof capture>>,
  regexes: readonly WorkshopTavernObservedRegexV1[],
  options: Readonly<{
    sourceComponentId: BuiltinRegexImplementation['sourceComponentId'];
    targetComponentId: BuiltinRegexImplementation['targetComponentId'];
    targetPrefix: string;
  }>,
): WorkshopTavernApplyPlanV1['builtinRegexChanges'] {
  return regexes.map((regex, index) => ({
    sourceId: snapshot.regexes.find(
      ({ regex: candidate }) => candidate.id === regex.id,
    )!.sourceId,
    sourceEntryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
      .members[index].sourceEntryId,
    targetEntryId: options.targetComponentId
      === WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy
      ? WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].sourceEntryId
      : WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].generatedEntryId,
    sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
    initial: { enabled: regex.enabled, content: regexContent(regex) },
    target: {
      enabled: regex.enabled,
      content: regexContent({
        ...regex,
        replaceString: `${options.targetPrefix}-${index}`,
      }),
    },
    implementation: {
      sourceComponentId: options.sourceComponentId,
      targetComponentId: options.targetComponentId,
    },
  }));
}

function ordinaryRegexChange(
  snapshot: Awaited<ReturnType<typeof capture>>,
  regex: WorkshopTavernObservedRegexV1,
  enabled: boolean,
): WorkshopTavernApplyPlanV1['builtinRegexChanges'][number] {
  const source = snapshot.regexes.find(
    ({ regex: candidate }) => candidate.id === regex.id,
  );
  if (!source) throw new TypeError('Expected captured Regex source');
  return {
    sourceId: source.sourceId,
    sourceEntryId: 'daoyuan.regex.ordinary_fixture',
    targetEntryId: 'daoyuan.regex.ordinary_fixture',
    sourceIdentity: { id: regex.id, scriptName: regex.scriptName },
    initial: { enabled: regex.enabled, content: regexContent(regex) },
    target: { enabled, content: regexContent(regex) },
    implementation: null,
  };
}

async function prepare(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlanV1,
  artifacts: readonly WorkshopTavernArtifactTransferV1[] =
    selectedPlan.packages.length === 0
      ? []
      : [artifactTransfer(selectedPlan)],
) {
  await harness.send({
    ...frameBase(),
    type: 'prepare-apply',
    actionId: 'action_prepare_0001',
    plan: selectedPlan,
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

async function apply(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlanV1,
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

describe('Workshop Tavern controller', () => {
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
      const consoleError = vi.spyOn(console, 'error')
        .mockImplementation(() => undefined);
      let rejectRead!: (error: unknown) => void;
      harness.adapter.getCurrentCharacterId = vi.fn(() => new Promise<string>(
        (_resolve, reject) => {
          rejectRead = reject;
        },
      ));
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

      expect(consoleError).not.toHaveBeenCalled();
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
    });
    expect(snapshot.environment.runtime).toEqual({
      sillyTavernVersion: '1.18.0',
      tavernHelperVersion: '4.8.19',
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
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_diagnostic_01',
    });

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
    });
    expect(JSON.stringify(harness.emitted.at(-1)))
      .not.toMatch(/secret|正文|Private Regex/u);
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('capture'),
      adapterError,
    );
  });

  it('reports an undefined adapter exception without replacing its value', async () => {
    const adapter = new FakeAdapter();
    adapter.scanError = undefined;
    const harness = createHarness(adapter);
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await harness.send({
      ...frameBase(),
      type: 'capture-snapshot',
      actionId: 'action_capture_undefined_01',
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('capture'),
      undefined,
    );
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
    expect(harness.verify).toHaveBeenCalledOnce();
    expect(harness.onApplySucceeded).toHaveBeenCalledOnce();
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
    expect(harness.onApplySucceeded).toHaveBeenCalledOnce();
  });

  it('keeps a verified apply successful when runtime refresh fails visibly', async () => {
    const refreshError = new Error('runtime refresh failure');
    const harness = createHarness();
    harness.onApplySucceeded.mockRejectedValueOnce(refreshError);
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_refresh_failure_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('runtime refresh'),
      refreshError,
    );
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
    expect(decodeWorkshopTavernSnapshotBytesV1(firstResult.snapshotBytes)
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
    const disablePlan = plan(disableSnapshot.snapshotId, { enabled: false });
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
      plan(enableSnapshot.snapshotId),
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

  it('reads enabled entity images only from valid current ownership', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = characterPlan(snapshot.snapshotId);
    await apply(harness, selectedPlan, 'action_apply_character_01');
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(9, 'locally edited'),
        id: 'LEGACY-IMPORTED-ID',
        substituteRegex: 2,
      }],
    };

    expect(await readWorkshopTavernRuntimeEntities(adapter))
      .toEqual([{
        packageId,
        version: '1.0.0',
        entryId,
        kind: 'character',
        displayName: '林雪',
        images: [{ url: imageUrl, theme: 'default', tags: [] }],
      }]);

    const unchangedSnapshot = await capture(harness);
    await expect(prepare(
      harness,
      characterPlan(unchangedSnapshot.snapshotId),
      [],
    )).resolves.toMatchObject({ type: 'prepared' });
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_tampered_01',
      plan: characterPlan(unchangedSnapshot.snapshotId, '伪造姓名'),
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
                    data: ledger,
                  },
                },
              }
            : candidate
        )),
      }],
    };

    await expect(readWorkshopTavernRuntimeEntities(adapter)).resolves.toEqual(
      [],
    );
    const oldLedgerSnapshot = await capture(harness);
    const reverifiedPlan = characterPlan(oldLedgerSnapshot.snapshotId);
    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_character_old_ledger_01',
      plan: reverifiedPlan,
      artifacts: [],
    });
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });
  });

  it('changes an exact primary switch without rewriting uncontrolled content', async () => {
    const adapter = new FakeAdapter();
    const primaryEntry = {
      ...entry(),
      uid: 41,
      name: 'User-owned primary lore',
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
    const selectedPlan = {
      ...plan(snapshot.snapshotId),
      primarySwitches: [{
        sourceId: snapshot.worldbookEntries[0].sourceId,
        enabled: false,
      }],
    };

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

  it('treats a primary Worldbook disappearing at the owner boundary as stale', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      primarySwitches: [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    };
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
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('changes one exact ordinary built-in Regex without touching its neighbors', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    const unrelated = builtinRegex(1, 'unrelated');
    adapter.state = { ...adapter.state, regexes: [unrelated, target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
    };

    const result = await apply(
      harness,
      selectedPlan,
      'action_apply_ordinary_regex_01',
      [],
    );

    expect(result.sourceSnapshotId).toBe(snapshot.snapshotId);
    expect(result.snapshotId).not.toBe(snapshot.snapshotId);
    expect(decodeWorkshopTavernSnapshotBytesV1(result.snapshotBytes).snapshotId)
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
    };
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

  it('rejects a local collision with a desired new managed Regex identity', async () => {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      regexes: [{
        ...builtinRegex(0, 'private-local-content'),
        id: managedRegexIds[0],
        scriptName: 'User-owned collision',
      }],
    };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan = managedRegexPlan(snapshot.snapshotId, [0]);
    const prepared = await prepare(harness, selectedPlan);

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_managed_collision_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes[0]).toMatchObject({
      scriptName: 'User-owned collision',
      replaceString: 'private-local-content',
    });
  });

  it('rejects a local ownership-marker collision before creating a managed Regex', async () => {
    const adapter = new FakeAdapter();
    const marker = managedRegexPlan('snapshot_marker_probe', [0])
      .regexes[0]!.regex.scriptName;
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
    const prepared = await prepare(
      harness,
      managedRegexPlan(snapshot.snapshotId, [0]),
    );

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_managed_marker_collision_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([expect.objectContaining({
      id: uncontrolledRegexId,
      scriptName: marker,
      replaceString: 'private-local-content',
    })]);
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...managedRegexPlan(snapshot.snapshotId, [0]),
      primarySwitches: [{
        sourceId: snapshot.worldbookEntries[0]!.sourceId,
        enabled: false,
      }],
    };
    const prepared = await prepare(harness, selectedPlan);

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_ambiguous_primary_uid_01',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
    expect(adapter.state.regexes).toEqual([]);
  });

  it('treats owner-write Regex drift as stale before any mutation', async () => {
    const adapter = new FakeAdapter();
    const target = builtinRegex(0, 'ordinary-target');
    adapter.state = { ...adapter.state, regexes: [target] };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
    };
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
    };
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
    };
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

  it.each(['id', 'scriptName'] as const)(
    'rejects a built-in Regex change when the physical %s is duplicated',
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
      const selectedPlan: WorkshopTavernApplyPlanV1 = {
        ...plan(snapshot.snapshotId, { installed: false }),
        builtinRegexChanges: [ordinaryRegexChange(snapshot, target, false)],
      };

      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: `action_prepare_duplicate_${duplicateField}`,
        plan: selectedPlan,
        artifacts: [],
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
      });
      expect(adapter.calls).toEqual([]);
    },
  );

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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: implementationChanges(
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
    };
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
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: implementationChanges(snapshot, workshopRegexes, {
        sourceComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        targetComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
        targetPrefix: 'legacy',
      }),
    };

    await apply(harness, selectedPlan, 'action_apply_builtin_legacy_01', []);

    expect(adapter.state.regexes.map(({ replaceString }) => replaceString))
      .toEqual(Array.from({ length: 8 }, (_, index) => `legacy-${index}`));
    expect(adapter.state.regexes.map(({ enabled }) => enabled))
      .toEqual(workshopRegexes.map(({ enabled }) => enabled));
  });

  it('rejects built-in content drift before the first mutation', async () => {
    const adapter = new FakeAdapter();
    const legacyRegexes = Array.from({ length: 8 }, (_, index) => (
      builtinRegex(index, `legacy-${index}`)
    ));
    adapter.state = { ...adapter.state, regexes: legacyRegexes };
    const harness = createHarness(adapter);
    const snapshot = await capture(harness);
    const selectedPlan: WorkshopTavernApplyPlanV1 = {
      ...plan(snapshot.snapshotId, { installed: false }),
      builtinRegexChanges: implementationChanges(snapshot, legacyRegexes, {
        sourceComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
        targetComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        targetPrefix: 'workshop',
      }),
    };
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

  it('never mutates Tavern state when artifact verification fails', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const selectedPlan = plan(snapshot.snapshotId);
    harness.verify.mockRejectedValueOnce(new Error('fixture verification failure'));

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_0002',
      plan: selectedPlan,
      artifacts: [artifactTransfer(selectedPlan)],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
  });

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
  });

  it('fails closed after restart when a partial first install left an orphan marker', async () => {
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
      { code: 'orphan-binding-marker' },
      { code: 'ownership-ambiguous' },
    ]));

    await restarted.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_prepare_restart_01',
      plan: plan(restartedSnapshot.snapshotId),
      artifacts: [artifactTransfer(plan(restartedSnapshot.snapshotId))],
    });
    expect(restarted.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: false,
    });
    expect(adapter.calls).toEqual([]);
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

  it('rejects a future or arbitrary message without invoking the host', async () => {
    const harness = createHarness();
    await harness.controller.handle({
      ...frameBase(),
      type: 'run-javascript',
      actionId: 'action_invalid_0001',
      sourceCode: 'alert(1)',
    }, (event) => harness.emitted.push(event));

    expect(harness.emitted).toEqual([]);
    expect(harness.adapter.calls).toEqual([]);
  });
});
