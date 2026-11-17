import type {
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewInteractionNodeV1,
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@daoyuan/previewer/view-model';

const PUBLISHERS = Array.from({ length: 9 }, (_, index) => `pub_v1_${String(index).padStart(32, '0')}`);
/** The Discord names the Registry publishes for the publishers above. */
const PUBLISHER_NAMES = ['墨白', '清风', '云游子', '灵犀', '丹心', '寒江', '听雨', '青衫', '归鸿'];

function modOwner(publisher: number, localName: string): string {
  return `mod:${PUBLISHERS[publisher % PUBLISHERS.length]}.${localName}`;
}

/** Node IDs of the heavy configuration fixture, after the design's sample card. */
export const configurationTestIds = Object.freeze({
  core: 'component:daoyuan.core',
  jingjie: 'component:daoyuan.realms',
  zongmen: 'component:daoyuan.sects',
  hanshan: 'package:dlc:daoyuan.snow',
  lianchi: 'package:dlc:daoyuan.rain',
  qingyun: `package:${modOwner(1, 'azure_cloud_sect')}`,
  leijie: `package:${modOwner(2, 'tribulation')}`,
  lingshou: `package:${modOwner(3, 'spirit_beasts')}`,
  youfang: `package:${modOwner(4, 'wandering_alchemist')}`,
  fanchen: `package:${modOwner(1, 'mortal_market')}`,
  mod: (index: number) => `package:${modOwner(index, `core_mod_${index}`)}`,
  qingyunMod: (index: number) => `package:${modOwner(index, `qingyun_mod_${index}`)}`,
  hanshanMod: (index: number) => `package:${modOwner(index, `snow_mod_${index}`)}`,
});

type NodeOverrides = Partial<Omit<LocalPreviewGraphNodeViewModelV1, 'nodeId' | 'kind' | 'ownerId'>>;

function configurationNodeFixture(
  nodeId: string,
  name: string,
  overrides: NodeOverrides = {},
): LocalPreviewGraphNodeViewModelV1 {
  const kind = nodeId.startsWith('component:') ? 'component' : 'package';
  const ownerId = nodeId.slice(nodeId.indexOf(':') + 1);
  return {
    nodeId,
    kind,
    ownerId,
    packageType: kind === 'package' ? (ownerId.startsWith('mod:') ? 'mod' : 'dlc') : null,
    componentRole: kind === 'component' ? 'ordinary' : null,
    label: { kind: 'named', name },
    publisherName: ownerId.startsWith('mod:') ? PUBLISHER_NAMES[PUBLISHERS.indexOf(ownerId.slice(4, ownerId.indexOf('.')))] ?? null : null,
    required: false,
    canChangeMembership: kind === 'package',
    membership: { actual: true, proposed: true },
    availableUpdateVersion: null,
    versions: { actual: '1.0.0', proposed: '1.0.0' },
    runtimeStatus: { actual: 'enabled', proposed: 'enabled' },
    availability: {
      actual: kind === 'package' ? 'available' : null,
      proposed: kind === 'package' ? 'available' : null,
    },
    change: 'preserved',
    changedEntryCount: 0,
    hardPinned: false,
    hardExcluded: false,
    provenance: kind === 'package' ? 'actual' : null,
    attention: 'none',
    blocked: false,
    diagnosticCodes: [],
    statusTokens: ['actual', 'proposed'],
    statusLabels: [kind === 'component' ? 'activated' : 'installed'],
    ...overrides,
  };
}

function configurationEdgeFixture(
  sourceNodeId: string,
  targetNodeId: string,
  kind: 'dependency' | 'conflict' = 'dependency',
  overrides: Partial<LocalPreviewGraphEdgeViewModelV1> = {},
): LocalPreviewGraphEdgeViewModelV1 {
  return {
    edgeId: `${kind}:${sourceNodeId}->${targetNodeId}`,
    kind,
    sourceNodeId,
    targetNodeId,
    declarations: {
      actual: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
      proposed: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
    },
    change: 'preserved',
    presence: { actual: 'installed', proposed: 'installed' },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['dependency'],
    ...overrides,
  };
}

/**
 * A heavy configuration of 312 items: 2 core components, 22 components, 41 DLC and 247 MODs, with one conflict,
 * one missing requirement and four adjustments. 182 MODs depend only on the core.
 */
export function heavyConfigurationGraph(): LocalPreviewGraphViewModelV1 {
  const id = configurationTestIds;
  const nodes: LocalPreviewGraphNodeViewModelV1[] = [
    configurationNodeFixture(id.core, '道源核心', { required: true, canChangeMembership: false }),
    configurationNodeFixture(id.jingjie, '境界体系', { required: true, canChangeMembership: false }),
    configurationNodeFixture(id.zongmen, '宗门系统'),
    configurationNodeFixture(id.hanshan, '寒山雪境', { change: 'settings-changed', changedEntryCount: 2, runtimeStatus: { actual: 'enabled', proposed: 'mixed' } }),
    configurationNodeFixture(id.lianchi, '莲池听雨', { availableUpdateVersion: '1.4.0', statusLabels: ['installed', 'update-available'] }),
    configurationNodeFixture(id.qingyun, '青云宗扩展', { attention: 'conflict', blocked: true, statusTokens: ['actual', 'proposed', 'conflict'] }),
    configurationNodeFixture(id.leijie, '雷劫重制', {
      attention: 'conflict',
      blocked: true,
      change: 'added',
      provenance: 'user',
      membership: { actual: false, proposed: true },
      versions: { actual: null, proposed: '2.4.1' },
      runtimeStatus: { actual: null, proposed: 'enabled' },
    }),
    configurationNodeFixture(id.lingshou, '灵兽图鉴', { attention: 'blocked', blocked: true }),
    configurationNodeFixture(id.youfang, '游方丹师', {
      change: 'removed',
      membership: { actual: true, proposed: false },
      versions: { actual: '1.0.0', proposed: null },
      runtimeStatus: { actual: 'enabled', proposed: null },
    }),
    configurationNodeFixture(id.fanchen, '凡尘市集', { change: 'version-changed', hardPinned: true, versions: { actual: '1.0.0', proposed: '1.1.0' } }),
  ];
  const edges: LocalPreviewGraphEdgeViewModelV1[] = [
    configurationEdgeFixture(id.jingjie, id.core),
    configurationEdgeFixture(id.zongmen, id.jingjie),
    configurationEdgeFixture(id.hanshan, id.core),
    configurationEdgeFixture(id.lianchi, id.jingjie),
    configurationEdgeFixture(id.lianchi, id.core),
    configurationEdgeFixture(id.qingyun, id.zongmen),
    configurationEdgeFixture(id.qingyun, id.hanshan),
    configurationEdgeFixture(id.leijie, id.lianchi, 'dependency', { change: 'added' }),
    configurationEdgeFixture(id.lingshou, id.qingyun),
    configurationEdgeFixture(id.youfang, id.fanchen, 'dependency', { change: 'removed' }),
    configurationEdgeFixture(id.fanchen, id.hanshan),
    // 青云宗扩展 declares a conflict with any version of 雷劫重制, which the user chose to install.
    configurationEdgeFixture(id.qingyun, id.leijie, 'conflict', {
      attention: 'conflict',
      statusLabels: ['conflict'],
      declarations: {
        actual: [{ declaredByNodeId: id.qingyun, targetNodeId: id.leijie, range: '*' }],
        proposed: [{ declaredByNodeId: id.qingyun, targetNodeId: id.leijie, range: '*' }],
      },
    }),
  ];
  for (let index = 0; index < 21; index += 1) {
    const nodeId = `component:daoyuan.part_${index}`;
    nodes.push(configurationNodeFixture(nodeId, `组件${index}`, index === 0 ? { runtimeStatus: { actual: 'mixed', proposed: 'mixed' } } : {}));
    edges.push(configurationEdgeFixture(nodeId, id.core));
  }
  for (let index = 0; index < 39; index += 1) {
    const nodeId = `package:dlc:daoyuan.region_${index}`;
    nodes.push(configurationNodeFixture(nodeId, `地域${index}`));
    edges.push(configurationEdgeFixture(nodeId, id.core));
  }
  for (let index = 0; index < 36; index += 1) {
    const nodeId = id.qingyunMod(index);
    nodes.push(configurationNodeFixture(nodeId, index === 0 ? '青云剑诀' : `凡人青${index}`));
    edges.push(configurationEdgeFixture(nodeId, id.qingyun));
  }
  for (let index = 0; index < 24; index += 1) {
    const nodeId = id.hanshanMod(index);
    nodes.push(configurationNodeFixture(nodeId, `凡人雪${index}`));
    edges.push(configurationEdgeFixture(nodeId, id.hanshan));
  }
  for (let index = 0; index < 182; index += 1) {
    const nodeId = id.mod(index);
    nodes.push(configurationNodeFixture(nodeId, `凡人${index}`, {
      ...(index < 6 ? { runtimeStatus: { actual: 'mixed', proposed: 'mixed' } } : {}),
      ...(index >= 170 && index < 179 ? { availableUpdateVersion: '1.1.0', statusLabels: ['installed', 'update-available'] } : {}),
    }));
    edges.push(configurationEdgeFixture(nodeId, id.core));
  }
  return {
    nodes,
    edges,
    unresolvedRelations: [{
      relationId: `dependency:${id.lingshou}->package:mod:${PUBLISHERS[0]!.replace(/0$/u, '9')}.archive`,
      kind: 'dependency',
      declaredByNodeId: id.lingshou,
      targetOwnerId: `mod:${PUBLISHERS[0]!.replace(/0$/u, '9')}.archive`,
      targetKind: 'package',
      targetNodeId: `package:mod:${PUBLISHERS[0]!.replace(/0$/u, '9')}.archive`,
      ranges: { actual: '>=0.3.0', proposed: '>=0.3.0' },
      change: 'preserved',
      verification: 'verified',
      attention: 'blocked',
    }],
    componentChoices: [],
    verdict: { status: 'verdict', verdict: 'invalid', reason: null, diagnosticCodes: ['DEPENDENCY_CONFLICT'] },
    summary: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      addedNodes: 1,
      removedNodes: 1,
      changedNodes: 4,
      conflictNodes: 2,
      blockedNodes: 3,
      unresolvedRelations: 1,
      componentsToActivate: 0,
      rolePoolSwitches: 0,
      packagesToInstall: 1,
      componentsToDeactivate: 0,
      packagesToUninstall: 1,
    },
  };
}

type DetailEntrySeed = Readonly<{
  kind: 'worldbook' | 'character' | 'script' | 'regex';
  title: string;
  enabled?: boolean;
  installed?: boolean | null;
  notRunning?: boolean;
}>;

/** Entries the design draws for 青云宗扩展, repeated under numbered titles to fill a larger item. */
const DETAIL_ENTRY_SEEDS: readonly DetailEntrySeed[] = [
  { kind: 'worldbook', title: '山门' },
  { kind: 'character', title: '林清远' },
  { kind: 'worldbook', title: '门规', installed: false },
  { kind: 'script', title: '宗门签到', notRunning: true },
  { kind: 'regex', title: '状态栏美化' },
  { kind: 'worldbook', title: '藏经阁', enabled: false },
];

/**
 * An item's detail as the Worker would load it for the inspector: its runtime switch, package actions and a page
 * and a half of entries, two of them adjusted.
 */
export function configurationNodeDetailFixture(
  graph: LocalPreviewGraphViewModelV1,
  request: Readonly<{ nodeKind: 'component' | 'package'; ownerId: string }>,
): LocalPreviewInteractionNodeV1 {
  const nodeId = `${request.nodeKind}:${request.ownerId}`;
  const node = graph.nodes.find((candidate) => candidate.nodeId === nodeId);
  const name = node?.label.kind === 'named' ? node.label.name : request.ownerId;
  const count = request.nodeKind === 'package' ? 9 : 6;
  return {
    nodeId,
    kind: request.nodeKind,
    ownerId: request.ownerId,
    label: node?.label ?? { kind: 'named', name },
    packageType: node?.packageType ?? null,
    versions: { installed: node?.versions.actual ?? null, next: node?.versions.proposed ?? null },
    membership: { installed: node?.membership.actual ?? true, next: node?.membership.proposed ?? true },
    hardPinned: node?.hardPinned ?? false,
    hardExcluded: node?.hardExcluded ?? false,
    canPinVersion: request.nodeKind === 'package',
    canChangeMembership: node?.canChangeMembership ?? false,
    required: node?.required ?? false,
    runtimeStatus: { installed: 'enabled', next: request.nodeKind === 'package' ? 'mixed' : 'enabled' },
    editable: true,
    canResetSwitchDefaults: false,
    canRestoreAllOriginal: false,
    contentStatus: 'exact',
    notice: null,
    entries: Array.from({ length: count }, (_, index) => {
      const seed = DETAIL_ENTRY_SEEDS[index % DETAIL_ENTRY_SEEDS.length]!;
      const round = Math.floor(index / DETAIL_ENTRY_SEEDS.length);
      const title = `${name.slice(0, 2)}·${seed.title}${round > 0 ? ` ${round + 1}` : ''}`;
      const next = seed.enabled ?? true;
      return {
        entryId: `${request.ownerId}.${seed.kind}.${seed.kind}_${index}`,
        title,
        kind: seed.kind,
        enabled: { installed: seed.installed === undefined ? next : seed.installed, next, default: next },
        notRunning: seed.notRunning ?? false,
        replacesLocalContent: false,
        editable: true,
        canResetSwitchDefault: false,
        content: {
          installedStatus: 'exact',
          nextStatus: 'exact',
          changedFromInstalled: false,
          detailAvailable: false,
          canRestoreOriginal: false,
        },
      };
    }),
  };
}

/** The four kinds of adjustment the design draws, one item each, with the entries each touches. */
export function configurationDiffFixture(): LocalPreviewUnifiedDiffViewModelV1 {
  const id = configurationTestIds;
  const item = (
    nodeId: string,
    name: string,
    groupId: LocalPreviewUnifiedNodeDiffItemV1['groupId'],
    fields: Partial<LocalPreviewUnifiedNodeDiffItemV1>,
  ): LocalPreviewUnifiedNodeDiffItemV1 => ({
    nodeId,
    kind: nodeId.startsWith('component:') ? 'component' : 'package',
    ownerId: nodeId.slice(nodeId.indexOf(':') + 1),
    label: { kind: 'named', name },
    groupId,
    beforeVersion: '1.0.0',
    afterVersion: '1.0.0',
    beforeRuntimeStatus: 'enabled',
    afterRuntimeStatus: 'enabled',
    beforeInstallationOwnership: 'manual',
    afterInstallationOwnership: 'manual',
    hardPinned: false,
    hardExcluded: false,
    componentReplacement: false,
    provenance: 'user',
    entryGroups: [],
    status: { kind: 'entries-adjusted' },
    ...fields,
  });
  const entry = (owner: string, kind: string, name: string, change: 'added' | 'removed' | 'enabled-changed', before: boolean | null, after: boolean | null) => ({
    entryId: `${owner.slice(owner.indexOf(':') + 1)}.${kind}.${name}`,
    kind,
    change,
    beforeEnabled: before,
    afterEnabled: after,
    beforeDefaultEnabled: before,
    afterDefaultEnabled: after,
  });
  return {
    groups: [
      { groupId: 'added', items: [item(id.leijie, '雷劫重制', 'added', {
        beforeVersion: null,
        afterVersion: '2.4.1',
        beforeRuntimeStatus: null,
        status: { kind: 'added' },
        entryGroups: [{ groupId: 'added', items: [
          entry(id.leijie, 'worldbook', '九重天雷', 'added', null, true),
          entry(id.leijie, 'script', '渡劫判定', 'added', null, true),
          entry(id.leijie, 'regex', '雷劫特效', 'added', null, true),
        ] }],
      })] },
      { groupId: 'version-changed', items: [item(id.fanchen, '凡尘市集', 'version-changed', {
        afterVersion: '1.1.0',
        hardPinned: true,
        status: { kind: 'version-changed' },
      })] },
      { groupId: 'removed', items: [item(id.youfang, '游方丹师', 'removed', {
        afterVersion: null,
        afterRuntimeStatus: null,
        hardExcluded: true,
        status: { kind: 'removed' },
        entryGroups: [{ groupId: 'removed', items: [
          entry(id.youfang, 'character', '药童', 'removed', true, null),
          entry(id.youfang, 'worldbook', '丹方总录', 'removed', true, null),
        ] }],
      })] },
      { groupId: 'settings-changed', items: [item(id.hanshan, '寒山雪境', 'settings-changed', {
        afterRuntimeStatus: 'mixed',
        status: { kind: 'runtime-changed' },
        entryGroups: [{ groupId: 'enabled-changed', items: [
          entry(id.hanshan, 'worldbook', '雪狐', 'enabled-changed', true, false),
        ] }],
      })] },
    ],
    summary: { hasChanges: true, changedNodes: 4, changedEntries: 14, unchangedNodes: 308 },
  };
}
