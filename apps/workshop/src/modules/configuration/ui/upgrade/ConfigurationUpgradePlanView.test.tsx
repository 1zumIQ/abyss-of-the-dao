import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import type {
  ConfigurationResolvedClosureDataV1,
  ConfigurationUpgradePlanResultV1,
} from '@/modules/configuration/domain';

import { ConfigurationUpgradePlanView } from './ConfigurationUpgradePlanView';

const CURRENT_ARTIFACT = '1'.repeat(64);
const NEXT_ARTIFACT = '2'.repeat(64);
const DEPENDENCY_ARTIFACT = '3'.repeat(64);
const MANIFEST_HASH = `sha256:${'4'.repeat(64)}`;
const TARGET_PACKAGE_ID = 'dlc:daoyuan.snow';
const DEPENDENCY_PACKAGE_ID = 'dlc:daoyuan.rain';
const PRESERVED_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const ADDED_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const REMOVED_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';

const currentClosure: ConfigurationResolvedClosureDataV1 = {
  status: 'resolved',
  resolverVersion: 1,
  core: {
    id: 'daoyuan.core',
    version: '5.2.0',
    cardManifestHash: MANIFEST_HASH,
  },
  components: [
    {
      id: 'daoyuan.core',
      required: true,
      enabled: true,
      effectiveVersion: '5.2.0',
    },
    {
      id: 'daoyuan.regex.core.mvu.statusbar',
      required: false,
      enabled: true,
      effectiveVersion: '5.2.0',
    },
  ],
  packages: [{
    id: TARGET_PACKAGE_ID,
    type: 'dlc',
    version: '1.0.0',
    artifactSha256: CURRENT_ARTIFACT,
    blobIds: [],
    selection: { kind: 'pinned' },
  }],
  disabledPackages: [],
  entryStates: [
    {
      owner: { kind: 'package', id: TARGET_PACKAGE_ID },
      entryId: PRESERVED_ENTRY_ID,
      kind: 'worldbook',
      enabled: false,
    },
    {
      owner: { kind: 'package', id: TARGET_PACKAGE_ID },
      entryId: REMOVED_ENTRY_ID,
      kind: 'regex',
      enabled: true,
    },
  ],
  loadOrder: [
    { kind: 'component', id: 'daoyuan.core' },
    { kind: 'component', id: 'daoyuan.regex.core.mvu.statusbar' },
    { kind: 'package', id: TARGET_PACKAGE_ID },
  ],
};

const nextClosure: ConfigurationResolvedClosureDataV1 = {
  ...currentClosure,
  components: currentClosure.components.map((component) => (
    component.id === 'daoyuan.regex.core.mvu.statusbar'
      ? { ...component, enabled: false }
      : component
  )),
  packages: [
    {
      id: DEPENDENCY_PACKAGE_ID,
      type: 'dlc',
      version: '1.0.0',
      artifactSha256: DEPENDENCY_ARTIFACT,
      blobIds: [],
      selection: { kind: 'highest-available' },
    },
    {
      id: TARGET_PACKAGE_ID,
      type: 'dlc',
      version: '2.0.0',
      artifactSha256: NEXT_ARTIFACT,
      blobIds: [],
      selection: { kind: 'highest-available' },
    },
  ],
  entryStates: [
    {
      owner: { kind: 'package', id: TARGET_PACKAGE_ID },
      entryId: PRESERVED_ENTRY_ID,
      kind: 'worldbook',
      enabled: false,
    },
    {
      owner: { kind: 'package', id: TARGET_PACKAGE_ID },
      entryId: ADDED_ENTRY_ID,
      kind: 'character',
      enabled: true,
    },
  ],
  loadOrder: [
    { kind: 'component', id: 'daoyuan.core' },
    { kind: 'package', id: DEPENDENCY_PACKAGE_ID },
    { kind: 'package', id: TARGET_PACKAGE_ID },
  ],
};

const planResult: ConfigurationUpgradePlanResultV1 = {
  planHash: '5'.repeat(64),
  plan: {
    schemaVersion: 1,
    data: {
      configurationId: '018f47b4-86ad-7f40-8000-000000000001',
      baseRevision: 7,
      baseClosureHash: '6'.repeat(64),
      catalogHash: '7'.repeat(64),
      packageIds: [TARGET_PACKAGE_ID],
      changes: [
        {
          kind: 'version_changed',
          packageId: TARGET_PACKAGE_ID,
          fromVersion: '1.0.0',
          fromArtifactSha256: CURRENT_ARTIFACT,
          toVersion: '2.0.0',
          toArtifactSha256: NEXT_ARTIFACT,
          entryMigrations: [
            {
              status: 'preserved',
              entryId: PRESERVED_ENTRY_ID,
              kind: 'worldbook',
              beforeEnabled: false,
              afterEnabled: false,
            },
            {
              status: 'added',
              entryId: ADDED_ENTRY_ID,
              kind: 'character',
              afterEnabled: true,
            },
            {
              status: 'removed',
              entryId: REMOVED_ENTRY_ID,
              kind: 'regex',
              beforeEnabled: true,
            },
          ],
        },
        {
          kind: 'added',
          packageId: DEPENDENCY_PACKAGE_ID,
          toVersion: '1.0.0',
          toArtifactSha256: DEPENDENCY_ARTIFACT,
          entryMigrations: [],
        },
      ],
      graphDiff: {
        loadOrder: {
          before: currentClosure.loadOrder,
          after: nextClosure.loadOrder,
          changed: true,
        },
        dependencies: {
          added: [{
            declaredBy: { kind: 'package', id: TARGET_PACKAGE_ID },
            target: { kind: 'package', id: DEPENDENCY_PACKAGE_ID },
            range: '^1.0.0',
          }],
          removed: [{
            declaredBy: { kind: 'package', id: TARGET_PACKAGE_ID },
            target: { kind: 'component', id: 'daoyuan.core' },
            range: '^5.2.0',
          }],
        },
        conflicts: {
          added: [],
          removed: [{
            declaredBy: { kind: 'package', id: TARGET_PACKAGE_ID },
            target: { kind: 'component', id: 'daoyuan.regex.core.mvu.statusbar' },
            range: '^5.2.0',
          }],
        },
      },
      nextRootIntent: {
        schemaVersion: 1,
        data: {
          cardDataName: '《道渊》 v5.2',
          enabledComponentIds: [],
          disabledComponentIds: ['daoyuan.regex.core.mvu.statusbar'],
          packages: [{
            id: TARGET_PACKAGE_ID,
            selection: {
              kind: 'pin',
              version: '2.0.0',
              artifactSha256: NEXT_ARTIFACT,
            },
          }],
          candidateSelections: [{
            id: DEPENDENCY_PACKAGE_ID,
            selection: {
              kind: 'pin',
              version: '1.0.0',
              artifactSha256: DEPENDENCY_ARTIFACT,
            },
          }],
          disabledPackages: [],
          entryPolicies: [],
        },
      },
      nextClosure: { schemaVersion: 1, data: nextClosure },
    },
  },
};

describe('ConfigurationUpgradePlanView', () => {
  it('renders immutable package and graph changes from the server plan', () => {
    const markup = renderToStaticMarkup(
      <ConfigurationUpgradePlanView
        planResult={planResult}
      />,
    );

    expect(markup).toContain('1.0.0');
    expect(markup).toContain('2.0.0');
    expect(markup).toContain(CURRENT_ARTIFACT);
    expect(markup).toContain(NEXT_ARTIFACT);
    expect(markup).toContain(DEPENDENCY_PACKAGE_ID);
    expect(markup).toContain('daoyuan.regex.core.mvu.statusbar');
    expect(markup).toContain('c-configuration-upgrade-graph-node');
    expect(markup).toContain('升级前加载顺序');
    expect(markup).toContain('升级后加载顺序');
    expect(markup).toContain('加载顺序已变化');
    expect(markup).toContain('依赖边');
    expect(markup).toContain('冲突声明');
    expect(markup).toContain('^1.0.0');
  });

  it('shows only the three entry migration statuses defined by the contract', () => {
    const markup = renderToStaticMarkup(
      <ConfigurationUpgradePlanView
        planResult={planResult}
      />,
    );

    expect(markup).toContain(PRESERVED_ENTRY_ID);
    expect(markup).toContain(ADDED_ENTRY_ID);
    expect(markup).toContain(REMOVED_ENTRY_ID);
    expect(markup).toContain('保留 1');
    expect(markup).toContain('新增 1');
    expect(markup).toContain('移除 1');
    expect(markup).not.toContain('重命名');
    expect(markup).not.toContain('孤儿');
    expect(markup).not.toContain('dangerouslySetInnerHTML');
  });
});
