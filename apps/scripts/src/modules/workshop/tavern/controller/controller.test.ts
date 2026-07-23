import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFrameMessageV1,
  type WorkshopTavernHostMessageV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/catalog/embed/protocol';
import { describe, expect, it, vi } from 'vitest';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterBindings,
} from '../adapters';
import type { WorkshopTavernHostWorldbookEntryV1 } from '../domain';
import { WorkshopTavernController } from './controller';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const installationId = '123e4567-e89b-42d3-a456-426614174000';
const artifactSha256 = 'a'.repeat(64);
const releaseDocumentSha256 = 'b'.repeat(64);
const indexSha256 = 'c'.repeat(64);
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const packageId = 'mod:publisher.example';

function clone<Value>(value: Value): Value {
  return structuredClone(value);
}

function entry(
  name = `[MOD][Example][1.0.0][${packageId}#${artifactSha256.slice(0, 16)}]`
    + `[${entryId}]`,
): Omit<WorkshopTavernHostWorldbookEntryV1, 'uid'> {
  return {
    name,
    enabled: true,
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
  state: CapturedWorkshopTavernState = {
    characterId: 'character-avatar.png',
    cardName: 'Character',
    bindings: { primary: null, additional: [] },
    worldbooks: [],
    regexes: [],
  };

  readonly calls: string[] = [];
  failRebind = false;

  async getCurrentCharacterId(): Promise<string> {
    return this.state.characterId;
  }

  async capture(): Promise<CapturedWorkshopTavernState> {
    return clone(this.state);
  }

  async replaceCharacterRegexes(
    regexes: readonly WorkshopTavernRegexV1[],
  ): Promise<void> {
    this.calls.push('regex');
    this.state = { ...this.state, regexes: clone([...regexes]) };
  }

  async replaceWorldbook(
    name: string,
    entries: readonly WorkshopTavernHostWorldbookEntryV1[],
  ): Promise<void> {
    this.calls.push(`worldbook:${name}`);
    this.state = {
      ...this.state,
      worldbooks: [
        ...this.state.worldbooks.filter((worldbook) => worldbook.name !== name),
        { name, entries: clone([...entries]) },
      ],
    };
  }

  async rebindCurrentCharacter(
    bindings: WorkshopTavernCharacterBindings,
  ): Promise<void> {
    this.calls.push('rebind');
    if (this.failRebind) throw new Error('fixture rebind failure');
    this.state = { ...this.state, bindings: clone(bindings) };
  }
}

function createHarness(adapter = new FakeAdapter()) {
  let nextId = 0;
  const verify = vi.fn(async () => undefined);
  const controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++nextId).padStart(8, '0')}`,
    createInstallationId: () => installationId,
  });
  const emitted: WorkshopTavernHostMessageV1[] = [];
  const send = async (message: WorkshopTavernFrameMessageV1) => {
    await controller.handle(message, (event) => emitted.push(event));
  };
  return { adapter, controller, emitted, send, verify };
}

function frameBase() {
  return {
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
  } as const;
}

function plan(snapshotId: string): WorkshopTavernApplyPlanV1 {
  return {
    snapshotId,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    packages: [{
      release: {
        packageId,
        version: '1.0.0',
        artifact: {
          sha256: artifactSha256,
          byteLength: 4,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256,
      },
      entries: [{
        entryId,
        kind: 'worldbook',
        enabled: true,
      }],
    }],
    worldbookEntries: [{
      identity: {
        packageId,
        version: '1.0.0',
        artifactSha256,
        entryId,
        kind: 'worldbook',
      },
      entry: entry(),
    }],
    regexes: [],
    primarySwitches: [],
  };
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

async function capture(harness: ReturnType<typeof createHarness>) {
  await harness.send({
    ...frameBase(),
    type: 'capture-snapshot',
    actionId: 'action_capture_0001',
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'snapshot') throw new TypeError('Expected snapshot');
  return event.snapshot;
}

async function prepare(
  harness: ReturnType<typeof createHarness>,
  selectedPlan: WorkshopTavernApplyPlanV1,
) {
  await harness.send({
    ...frameBase(),
    type: 'prepare-apply',
    actionId: 'action_prepare_0001',
    plan: selectedPlan,
    artifacts: [artifactTransfer(selectedPlan)],
  });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'prepared') throw new TypeError('Expected prepared');
  return event;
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

    expect(harness.emitted.at(-1)?.type).toBe('result');
    expect(harness.adapter.calls).toEqual([
      `worldbook:DaoYuan Workshop · ${installationId}`,
      'rebind',
    ]);
    expect(harness.verify).toHaveBeenCalledOnce();
    const callCount = harness.adapter.calls.length;

    await harness.send(applyMessage);
    expect(harness.emitted.at(-1)?.type).toBe('result');
    expect(harness.adapter.calls).toHaveLength(callCount);
  });

  it('rejects preflight drift before the first mutation', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);
    const prepared = await prepare(harness, plan(snapshot.snapshotId));
    harness.adapter.state = {
      ...harness.adapter.state,
      cardName: 'Changed Character',
    };

    await harness.send({
      ...frameBase(),
      type: 'apply-prepared',
      actionId: 'action_apply_000002',
      previewId: prepared.previewId,
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
    });
    expect(harness.adapter.calls).toEqual([]);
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
