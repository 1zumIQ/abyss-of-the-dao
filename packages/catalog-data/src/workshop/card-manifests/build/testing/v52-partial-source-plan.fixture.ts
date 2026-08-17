import {
  type CardComponentV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import type { CardManifestSourcePlan } from '../source-builder';

const components: CardComponentV1[] = [
  {
    id: 'daoyuan.core',
    displayName: 'daoyuan.core',
    description: '',
    required: true,
    memberEntryIds: [],
    dependencies: {},
    conflicts: {},
  },
  {
    id: 'daoyuan.worldbook.core',
    displayName: 'daoyuan.worldbook.core',
    description: '',
    required: false,
    memberEntryIds: [],
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  {
    id: 'daoyuan.worldbook.core.mvu',
    displayName: 'daoyuan.worldbook.core.mvu',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.worldbook.mvu_update'],
    dependencies: { 'daoyuan.worldbook.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  {
    id: 'daoyuan.regex.core',
    displayName: 'daoyuan.regex.core',
    description: '',
    required: false,
    memberEntryIds: [],
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  {
    id: 'daoyuan.regex.core.mvu.statusbar',
    displayName: 'daoyuan.regex.core.mvu.statusbar',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.regex.mvu_statusbar'],
    dependencies: { 'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  {
    id: 'daoyuan.聚宝乾坤',
    displayName: 'daoyuan.聚宝乾坤',
    description: '',
    required: false,
    memberEntryIds: [],
    dependencies: { 'daoyuan.worldbook.core': '>=5.0.0 <6.0.0' },
    conflicts: {},
  },
  {
    id: 'daoyuan.桃花灼灼',
    displayName: 'daoyuan.桃花灼灼',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.character.桃幽'],
    dependencies: { 'daoyuan.worldbook.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
  },
];

export const V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE = {
  coreVersion: '5.2.0',
  source: {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
  },
  components,
  entries: [
    {
      entryId: 'daoyuan.worldbook.mvu_update',
      kind: 'worldbook',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'worldbook',
        sourceId: 227,
        sourceName: '[mvu_update]',
      },
    },
    {
      entryId: 'daoyuan.character.桃幽',
      kind: 'character',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'worldbook',
        sourceId: 293,
        sourceName: '人物详情：桃幽',
      },
    },
    {
      entryId: 'daoyuan.regex.mvu_statusbar',
      kind: 'regex',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'regex',
        sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        sourceName: 'MVU状态栏',
      },
    },
  ],
} satisfies CardManifestSourcePlan;
