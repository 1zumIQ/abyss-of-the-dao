import { describe, expect, it } from '@jest/globals';

import type {
  ConfigurationResolvedClosureDataV1,
  ConfigurationRootIntentDataV1,
} from './contracts';
import {
  applyConfigurationEntryAction,
  applyConfigurationNodeAction,
} from './intent-actions';

const HASH = 'a'.repeat(64);
const NEXT_HASH = 'b'.repeat(64);
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const PACKAGE_ID = 'dlc:daoyuan.snow';
const COMPONENT_ID = 'daoyuan.worldbook.core';

const intent: ConfigurationRootIntentDataV1 = {
  cardDataName: '《道渊》 v5.2',
  enabledComponentIds: [COMPONENT_ID],
  disabledComponentIds: [],
  packages: [{
    id: PACKAGE_ID,
    selection: { kind: 'pin', version: '1.0.0', artifactSha256: HASH },
  }],
  candidateSelections: [],
  disabledPackages: [],
  entryPolicies: [
    { ownerId: COMPONENT_ID, policy: { kind: 'reset-to-defaults' } },
    { ownerId: PACKAGE_ID, policy: { kind: 'reset-to-defaults' } },
  ],
};

const closure: ConfigurationResolvedClosureDataV1 = {
  status: 'resolved',
  resolverVersion: 1,
  core: {
    id: 'daoyuan.core',
    version: '5.2.0',
    cardManifestHash: `sha256:${NEXT_HASH}`,
  },
  components: [
    {
      id: 'daoyuan.core',
      required: true,
      enabled: true,
      effectiveVersion: '5.2.0',
    },
    {
      id: COMPONENT_ID,
      required: false,
      enabled: true,
      effectiveVersion: '5.2.0',
    },
  ],
  packages: [{
    id: PACKAGE_ID,
    type: 'dlc',
    version: '1.0.0',
    artifactSha256: HASH,
    blobIds: [`sha256:${HASH}`],
    selection: { kind: 'pinned' },
  }],
  disabledPackages: [],
  entryStates: [
    {
      owner: { kind: 'component', id: COMPONENT_ID },
      entryId: 'daoyuan.worldbook.core.entry',
      kind: 'worldbook',
      enabled: true,
    },
    {
      owner: { kind: 'package', id: PACKAGE_ID },
      entryId: ENTRY_ID,
      kind: 'regex',
      enabled: true,
    },
  ],
  loadOrder: [
    { kind: 'component', id: 'daoyuan.core' },
    { kind: 'component', id: COMPONENT_ID },
    { kind: 'package', id: PACKAGE_ID },
  ],
};

describe('configuration intent actions', () => {
  it('disables and re-enables a package using its exact immutable release', () => {
    const disabled = applyConfigurationNodeAction(intent, closure, {
      kind: 'package',
      id: PACKAGE_ID,
      enabled: false,
    });

    expect(disabled.packages).toEqual([]);
    expect(disabled.disabledPackages).toEqual([{
      id: PACKAGE_ID,
      version: '1.0.0',
      artifactSha256: HASH,
    }]);
    expect(disabled.entryPolicies.some(({ ownerId }) => ownerId === PACKAGE_ID)).toBe(false);

    const disabledClosure: ConfigurationResolvedClosureDataV1 = {
      ...closure,
      packages: [],
      disabledPackages: [{
        ...closure.packages[0],
        blobIds: [`sha256:${HASH}`],
      }],
      entryStates: closure.entryStates.map((entry) => (
        entry.owner.id === PACKAGE_ID ? { ...entry, enabled: false } : entry
      )),
      loadOrder: closure.loadOrder.filter(({ id }) => id !== PACKAGE_ID),
    };
    const reenabled = applyConfigurationNodeAction(disabled, disabledClosure, {
      kind: 'package',
      id: PACKAGE_ID,
      enabled: true,
    });

    expect(reenabled.packages).toEqual([{
      id: PACKAGE_ID,
      selection: { kind: 'pin', version: '1.0.0', artifactSha256: HASH },
    }]);
    expect(reenabled.disabledPackages).toEqual([]);
    expect(reenabled.entryPolicies.find(({ ownerId }) => ownerId === PACKAGE_ID)).toEqual({
      ownerId: PACKAGE_ID,
      policy: { kind: 'reset-to-defaults' },
    });
  });

  it('uses one-time solve selection for a package that has never been enabled', () => {
    const added = applyConfigurationNodeAction(intent, closure, {
      kind: 'package',
      id: 'dlc:daoyuan.rain',
      enabled: true,
    });

    expect(added.packages).toContainEqual({
      id: 'dlc:daoyuan.rain',
      selection: { kind: 'solve' },
    });
  });

  it('resets component members only when the node is re-enabled', () => {
    const disabled = applyConfigurationNodeAction(intent, closure, {
      kind: 'component',
      id: COMPONENT_ID,
      enabled: false,
    });
    expect(disabled.enabledComponentIds).toEqual([]);
    expect(disabled.disabledComponentIds).toEqual([COMPONENT_ID]);

    const disabledClosure: ConfigurationResolvedClosureDataV1 = {
      ...closure,
      components: closure.components.map((component) => (
        component.id === COMPONENT_ID ? { ...component, enabled: false } : component
      )),
      entryStates: closure.entryStates.map((entry) => (
        entry.owner.id === COMPONENT_ID ? { ...entry, enabled: false } : entry
      )),
      loadOrder: closure.loadOrder.filter(({ id }) => id !== COMPONENT_ID),
    };
    const reenabled = applyConfigurationNodeAction(disabled, disabledClosure, {
      kind: 'component',
      id: COMPONENT_ID,
      enabled: true,
    });

    expect(reenabled.entryPolicies.find(({ ownerId }) => ownerId === COMPONENT_ID)).toEqual({
      ownerId: COMPONENT_ID,
      policy: { kind: 'reset-to-defaults' },
    });
  });

  it('changes one entry through a complete source-bound policy without changing the graph', () => {
    const updated = applyConfigurationEntryAction(intent, closure, {
      owner: { kind: 'package', id: PACKAGE_ID },
      entryId: ENTRY_ID,
      enabled: false,
    });

    expect(updated.enabledComponentIds).toEqual(intent.enabledComponentIds);
    expect(updated.disabledComponentIds).toEqual(intent.disabledComponentIds);
    expect(updated.packages).toEqual(intent.packages);
    expect(updated.disabledPackages).toEqual(intent.disabledPackages);
    expect(updated.entryPolicies.find(({ ownerId }) => ownerId === PACKAGE_ID)).toEqual({
      ownerId: PACKAGE_ID,
      policy: {
        kind: 'preserve-current',
        source: {
          kind: 'package',
          version: '1.0.0',
          artifactSha256: HASH,
        },
        entries: [{ entryId: ENTRY_ID, enabled: false }],
      },
    });
  });
});
