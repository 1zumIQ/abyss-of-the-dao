import {
  cardManifestCodec,
  type CardComponentV1,
} from '../contracts';

const DAOYUAN_CORE_DEPENDENCY = {
  'daoyuan.core': '>=4.9.0 <6.0.0',
};
const WORLD_BOOK_CORE_DEPENDENCY = {
  'daoyuan.worldbook.core': '>=4.9.0 <6.0.0',
};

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
    dependencies: DAOYUAN_CORE_DEPENDENCY,
    conflicts: {},
  },
  {
    id: 'daoyuan.worldbook.core.mvu',
    displayName: 'daoyuan.worldbook.core.mvu',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.worldbook.mvu_update'],
    dependencies: WORLD_BOOK_CORE_DEPENDENCY,
    conflicts: {},
  },
  {
    id: 'daoyuan.regex.core',
    displayName: 'daoyuan.regex.core',
    description: '',
    required: false,
    memberEntryIds: [],
    dependencies: DAOYUAN_CORE_DEPENDENCY,
    conflicts: {},
  },
  {
    id: 'daoyuan.regex.core.mvu.statusbar',
    displayName: 'daoyuan.regex.core.mvu.statusbar',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.regex.mvu_statusbar'],
    dependencies: {
      'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0',
    },
    conflicts: {},
  },
  {
    id: 'daoyuan.聚宝乾坤',
    displayName: 'daoyuan.聚宝乾坤',
    description: '',
    required: false,
    memberEntryIds: [],
    dependencies: {
      'daoyuan.worldbook.core': '>=5.0.0 <6.0.0',
    },
    conflicts: {},
  },
  {
    id: 'daoyuan.桃花灼灼',
    displayName: 'daoyuan.桃花灼灼',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.character.桃幽'],
    dependencies: {
      'daoyuan.worldbook.core': '>=5.2.0 <6.0.0',
    },
    conflicts: {},
  },
];

/**
 * Deliberately incomplete. It contains only the stable entry IDs explicitly
 * named by the accepted architecture document and must never enter the
 * production published-manifest registry.
 */
export const V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE = cardManifestCodec.encode({
  coreVersion: '5.2.0',
  source: {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
    contentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
  components,
  entries: [
    {
      entryId: 'daoyuan.worldbook.mvu_update',
      kind: 'worldbook',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 227,
        sourceName: '[mvu_update]',
        contentHash: 'sha256:05400ead5763d7cac363c1f92582a3ec001789f42cf72b935ae32ee1dacfa7ca',
      },
    },
    {
      entryId: 'daoyuan.character.桃幽',
      kind: 'character',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 293,
        sourceName: '人物详情：桃幽',
        contentHash: 'sha256:8d590313e5690b3e427fbf41787d0ff6caa9c1348b6a491919429c2a099c2c21',
      },
    },
    {
      entryId: 'daoyuan.regex.mvu_statusbar',
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        sourceName: 'MVU状态栏',
        contentHash: 'sha256:513152a92ed218861741906bf331cf405a371eeb014940f9bf691fc2b24dfc37',
      },
      tavernRegex: {
        id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        scriptName: 'MVU状态栏',
        enabled: true,
        findRegex: '<state>',
        replaceString: '<main />',
        trimStrings: [],
        source: {
          userInput: true,
          aiOutput: true,
          slashCommand: false,
          worldInfo: false,
          reasoning: false,
        },
        destination: { display: true, prompt: true },
        runOnEdit: false,
        minDepth: null,
        maxDepth: null,
      },
    },
  ],
});
