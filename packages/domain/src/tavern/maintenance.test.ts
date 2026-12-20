import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  boundWorkshopTavernMaintenanceDisplayName,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  workshopTavernInstallationInspectionSchemaV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
} from './contracts';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const frameBase = { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce } as const;
const hostBase = { source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce } as const;
const planHash = 'a'.repeat(64);

const shippedReadyCapabilities = {
  captureSnapshot: true,
  prepareApply: true,
  applyPrepared: true,
  transferableArtifacts: true,
  transferableSnapshots: true,
  pageOwnedChrome: true,
} as const;

function record(overrides: Partial<WorkshopTavernInstallationRecordV1> = {}): WorkshopTavernInstallationRecordV1 {
  return {
    handle: 'record_0123456789',
    worldbookName: 'DaoYuan Workshop · Example',
    nameTruncated: false,
    status: 'orphan',
    reasons: ['unbound'],
    owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
    installation: {
      revision: 2,
      packages: [{
        packageId: 'mod:publisher.example',
        displayName: 'Example',
        version: '1.0.0',
        installationOwnership: 'manual',
      }],
    },
    actions: ['bind', 'delete'],
    ...overrides,
  };
}

function inspection(
  overrides: Partial<WorkshopTavernInstallationInspectionV1> = {},
): WorkshopTavernInstallationInspectionV1 {
  return {
    inspectionId: 'inspection_0123456789',
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Alice', managedHandle: null, ownershipBlocked: false },
    records: [record()],
    omittedRecordCount: 0,
    ...overrides,
  };
}

describe('Workshop Tavern installation maintenance wire', () => {
  it('keeps the Reset capability on the current Host envelope', () => {
    const ready = {
      ...hostBase,
      type: 'ready' as const,
      actionId: 'connect_0123456789',
      releaseId: 'release_0123456789',
      generation: 1,
      capabilities: {
        ...shippedReadyCapabilities,
        installationMaintenance: true,
        installationReset: true,
      },
    };
    expect(workshopTavernHostMessageCodec.encode(ready).schemaVersion).toBe(12);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: ready }).success).toBe(false);
  });

  it('encodes maintenance commands as frame v2 while older commands keep v1', () => {
    const messages: WorkshopTavernFrameMessage[] = [
      { ...frameBase, type: 'inspect-installations', actionId: 'action_0123456789' },
      {
        ...frameBase,
        type: 'prepare-maintenance',
        actionId: 'action_0123456789',
        inspectionId: 'inspection_0123456789',
        repairs: [{ op: 'detach', handle: 'record_0123456789' }],
      },
      {
        ...frameBase,
        type: 'prepare-reset',
        actionId: 'action_0123456789',
        inspectionId: 'inspection_0123456789',
        manifest: { coreVersion: '5.7.0' },
      },
      {
        ...frameBase,
        type: 'prepare-global-reset',
        actionId: 'action_0123456789',
      },
      {
        ...frameBase,
        type: 'apply-maintenance',
        actionId: 'action_0123456789',
        previewId: 'preview_0123456789',
        planHash,
      },
    ];
    for (const message of messages) {
      const encoded = workshopTavernFrameMessageCodec.encode(message);
      expect(encoded.schemaVersion).toBe(message.type === 'prepare-maintenance' || message.type === 'inspect-installations' || message.type === 'apply-maintenance' ? 2 : 3);
      expect(workshopTavernFrameMessageCodec.decode(encoded).data).toEqual(message);
      expect(workshopTavernFrameMessageCodec.safeDecode({ schemaVersion: 1, data: message }).success).toBe(false);
      if (message.type === 'prepare-reset' || message.type === 'prepare-global-reset') {
        expect(workshopTavernFrameMessageCodec.safeDecode({ schemaVersion: 2, data: message }).success).toBe(false);
      }
      expect(workshopTavernFrameMessageCodec.safeDecode({ ...encoded, data: { ...message, extra: true } }).success)
        .toBe(false);
    }
    expect(workshopTavernFrameMessageCodec.encode({
      ...frameBase,
      type: 'capture-snapshot',
      actionId: 'action_0123456789',
    }).schemaVersion).toBe(1);
  });

  it('bounds and deduplicates requested repairs', () => {
    const prepare = (repairs: unknown) => workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 2,
      data: {
        ...frameBase,
        type: 'prepare-maintenance',
        actionId: 'action_0123456789',
        inspectionId: 'inspection_0123456789',
        repairs,
      },
    }).success;
    const handle = (index: number) => `record_${String(index).padStart(10, '0')}`;
    expect(prepare([])).toBe(false);
    expect(prepare(Array.from({ length: WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs }, (_, index) => ({
      op: 'unbind', handle: handle(index),
    })))).toBe(true);
    expect(prepare(Array.from({ length: WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs + 1 }, (_, index) => ({
      op: 'unbind', handle: handle(index),
    })))).toBe(false);
    expect(prepare([{ op: 'detach', handle: handle(1) }, { op: 'delete', handle: handle(1) }])).toBe(false);
    expect(prepare([{ op: 'migrate', handle: handle(1) }])).toBe(false);
    expect(prepare([{ op: 'bind', handle: 'DaoYuan Workshop · raw name' }])).toBe(false);
  });

  it('writes native migration switch sources only in host v12', () => {
    const message = {
      ...hostBase,
      type: 'installations',
      actionId: 'action_0123456789',
      inspection: inspection({
        switchSources: [{
          label: 'Alice', recordHandle: null,
          switches: [{ entryId: 'daoyuan.character.example', enabled: false }],
        }],
      }),
    } as const;
    const encoded = workshopTavernHostMessageCodec.encode(message);
    expect(encoded.schemaVersion).toBe(12);
    expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual(message);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: message }).success).toBe(false);
  });

  it('announces maintenance only in host v9 ready and keeps v1-v8 ready unchanged', () => {
    const ready = {
      ...hostBase,
      type: 'ready',
      actionId: 'connect_0123456789',
      releaseId: 'release-1',
      generation: 1,
      capabilities: { ...shippedReadyCapabilities, installationMaintenance: true },
    } as const;
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(ready)).data).toEqual(ready);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: ready }).success).toBe(false);
    const shipped = { ...ready, capabilities: shippedReadyCapabilities };
    for (const schemaVersion of [1, 8, 9]) {
      const decoded = workshopTavernHostMessageCodec.decode({ schemaVersion, data: shipped }).data;
      expect(decoded).toEqual(shipped);
      expect(decoded.type === 'ready' && decoded.capabilities.installationMaintenance).toBeFalsy();
    }
  });

  it('keeps the all-character Reset capability on host v12', () => {
    const ready = {
      ...hostBase,
      type: 'ready' as const,
      actionId: 'connect_0123456789',
      releaseId: 'release-1',
      generation: 1,
      capabilities: {
        ...shippedReadyCapabilities,
        installationMaintenance: true,
        installationReset: true,
        installationGlobalReset: true,
      },
    };
    expect(workshopTavernHostMessageCodec.encode(ready).schemaVersion).toBe(12);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: ready }).success).toBe(false);
  });

  it('carries bounded inspections in host v9', () => {
    const installations = {
      ...hostBase,
      type: 'installations',
      actionId: 'action_0123456789',
      inspection: inspection({
        currentCard: { displayName: 'Alice', managedHandle: 'record_0123456789', ownershipBlocked: false },
        records: [record({ diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' } })],
      }),
    } as const;
    const encoded = workshopTavernHostMessageCodec.encode(installations);
    expect(encoded.schemaVersion).toBe(9);
    expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual(installations);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: installations }).success).toBe(false);

    const result = {
      ...hostBase,
      type: 'maintenance-result',
      actionId: 'action_0123456789',
      previewId: 'preview_0123456789',
      inspection: inspection(),
    } as const;
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(result)).data)
      .toEqual(result);
    const prepared = {
      ...hostBase,
      type: 'maintenance-prepared',
      actionId: 'action_0123456789',
      inspectionId: 'inspection_0123456789',
      previewId: 'preview_0123456789',
      planHash,
      summary: { bind: 1, unbind: 0, detach: 1, delete: 0 },
    } as const;
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(prepared)).data)
      .toEqual(prepared);
    const resetPrepared = {
      ...hostBase,
      type: 'reset-prepared',
      actionId: 'action_0123456789',
      inspectionId: 'inspection_0123456789',
      previewId: 'preview_reset_0123456789',
      planHash,
      summary: {
        worldbooks: 1,
        worldbookNames: ['Worldbook'] as string[],
        coreWorldbookEntries: 2,
        coreRegexes: 1,
        coreScripts: 1,
        exclusiveRegexes: 2,
        exclusiveScripts: 1,
        coreRestoreAvailable: true,
      },
    } as const;
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(resetPrepared)).data)
      .toEqual(resetPrepared);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: resetPrepared }).success).toBe(false);
    const globalResetPrepared = {
      ...hostBase,
      type: 'global-reset-prepared',
      actionId: 'action_0123456789',
      previewId: 'preview_global_0123456789',
      planHash,
      summary: {
        characters: 2,
        worldbooks: 3,
        regexes: 4,
        scripts: 5,
        unrecognized: 1,
        retained: 2,
        failures: 0,
      },
    } as const;
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(globalResetPrepared)).data)
      .toEqual(globalResetPrepared);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: globalResetPrepared }).success).toBe(false);
  });

  it('rejects inspections that would leak or overflow', () => {
    const valid = (value: unknown) => workshopTavernInstallationInspectionSchemaV1.safeParse(value).success;
    expect(valid(inspection())).toBe(true);
    expect(valid(inspection({ records: [record({ worldbookName: 'x'.repeat(81) })] }))).toBe(false);
    expect(valid(inspection({ records: [record({ worldbookName: '\u0000hidden' })] }))).toBe(false);
    expect(valid(inspection({ records: [{ ...record(), installationId: '123e4567-e89b-42d3-a456-426614174000' } as never] })))
      .toBe(false);
    expect(valid(inspection({
      records: [{ ...record(), owner: { ...record().owner, characterId: 'alice.png' } } as never],
    }))).toBe(false);
    expect(valid(inspection({
      records: Array.from({ length: WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records + 1 }, (_, index) => record({
        handle: `record_${String(index).padStart(10, '0')}`,
      })),
    }))).toBe(false);
    expect(valid(inspection({ records: [record(), record()] }))).toBe(false);
    expect(valid(inspection({ records: [record({ actions: ['bind', 'bind'] })] }))).toBe(false);
    expect(valid(inspection({
      currentCard: { displayName: 'Alice', managedHandle: 'record_9999999999', ownershipBlocked: false },
    }))).toBe(false);
    expect(valid(inspection({
      records: [record({
        status: 'unreadable',
        installation: null,
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-operation-timeout' },
      })],
    }))).toBe(true);
  });

  it('names maintenance failures and book deletion only in host v9', () => {
    const failure: WorkshopTavernHostMessage = {
      ...hostBase,
      type: 'failure',
      actionId: 'action_0123456789',
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'installation-maintenance', field: 'repair-target', reason: 'repair-postcondition' },
      evidence: {
        persistence: {
          status: 'recorded',
          confirmedWriteCount: 1,
          completion: 'partial-unknown',
          writes: [
            { target: 'character-binding', outcome: 'confirmed', elapsedMs: 3 },
            { target: 'worldbook-deletion', outcome: 'unknown', elapsedMs: 4 },
          ],
          omittedWriteCount: 0,
        },
        verification: { status: 'mismatch', slot: 'installations' },
      },
    };
    expect(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(failure)).data)
      .toEqual(failure);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: failure }).success).toBe(false);
  });

  it('bounds display names by code point without splitting pairs or keeping controls', () => {
    expect(boundWorkshopTavernMaintenanceDisplayName('Alice')).toEqual({ name: 'Alice', truncated: false });
    const long = boundWorkshopTavernMaintenanceDisplayName('😀'.repeat(81));
    expect(long).toEqual({ name: '😀'.repeat(80), truncated: true });
    expect(boundWorkshopTavernMaintenanceDisplayName('a\u0000b\uD800')).toEqual({
      name: 'a�b�',
      truncated: false,
    });
  });
});
