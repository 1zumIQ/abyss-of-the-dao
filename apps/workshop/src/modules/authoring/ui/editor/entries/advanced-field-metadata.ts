export type WorldbookAdvancedFieldMetadata = Readonly<{
  controlSuffix: string;
  meaning: string;
  defaultValue: string;
  validRange: string;
}>;

export const WORLDBOOK_ADVANCED_FIELD_METADATA = {
  useProbability: {
    controlSuffix: 'use-probability',
    meaning: '关键词匹配成功后，再按设定概率决定这个条目是否生效。',
    defaultValue: '开启',
    validRange: '开启或关闭',
  },
  probability: {
    controlSuffix: 'probability',
    meaning: '数字越高，条目在匹配成功后越容易生效。',
    defaultValue: '100%',
    validRange: '0–100 的整数',
  },
  depth: {
    controlSuffix: 'depth',
    meaning: '选择“指定深度”时，决定内容插入到最近第几条消息之前。',
    defaultValue: '4',
    validRange: '0–9999 的整数',
  },
  scanDepth: {
    controlSuffix: 'scan-depth',
    meaning: '只在最近这些消息中查找关键词；留空则跟随应用设置。',
    defaultValue: '跟随应用设置',
    validRange: '留空，或 0–1000',
  },
  excludeRecursion: {
    controlSuffix: 'exclude-recursion',
    meaning: '后续扫描不会再从这个条目的内容里查找关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  preventRecursion: {
    controlSuffix: 'prevent-recursion',
    meaning: '这个条目生效后，不再继续触发其他世界书条目。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  delayUntilRecursion: {
    controlSuffix: 'delay-recursion',
    meaning: '决定条目立即参与匹配，还是等到递归扫描后再参与。',
    defaultValue: '立即参与',
    validRange: '立即、进入递归后，或指定轮次',
  },
  delayRecursionCount: {
    controlSuffix: 'delay-recursion-count',
    meaning: '选择“指定递归轮次”时，条目从第几轮开始参与匹配。',
    defaultValue: '2',
    validRange: '大于等于 2 的整数',
  },
  selectiveLogic: {
    controlSuffix: 'selective-logic',
    meaning: '开启“选择性匹配”时，决定主要和次要关键词如何组合。',
    defaultValue: '任一主要 + 任一次要',
    validRange: '列表中的 4 种组合规则',
  },
  wholeWords: {
    controlSuffix: 'whole-words',
    meaning: '开启后，只在关键词作为完整词语出现时匹配。',
    defaultValue: '跟随应用设置',
    validRange: '跟随应用、开启或关闭',
  },
  caseSensitive: {
    controlSuffix: 'case-sensitive',
    meaning: '开启后，英文关键词的大小写必须完全一致。',
    defaultValue: '跟随应用设置',
    validRange: '跟随应用、开启或关闭',
  },
  group: {
    controlSuffix: 'group',
    meaning: '同名分组中的条目会相互竞争，通常只选中一个。',
    defaultValue: '留空',
    validRange: '留空，或填写分组名称',
  },
  groupWeight: {
    controlSuffix: 'group-weight',
    meaning: '数字越大，这个条目在同组竞争中越容易被选中。',
    defaultValue: '100',
    validRange: '1–999999 的整数',
  },
  groupOverride: {
    controlSuffix: 'group-override',
    meaning: '同组竞争时优先按条目顺序选择，而不是按权重随机抽取。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  groupScoring: {
    controlSuffix: 'group-scoring',
    meaning: '同组竞争时，把关键词的匹配程度计入选择结果。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  vectorized: {
    controlSuffix: 'vectorized',
    meaning: '允许支持此功能的应用按语义相似度寻找相关内容。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  sticky: {
    controlSuffix: 'sticky',
    meaning: '条目生效后，还要连续保持多少条消息。',
    defaultValue: '留空（不持续）',
    validRange: '留空，或 0–999999',
  },
  cooldown: {
    controlSuffix: 'cooldown',
    meaning: '条目失效后，要经过多少条消息才能再次生效。',
    defaultValue: '留空（无冷却）',
    validRange: '留空，或 0–999999',
  },
  delay: {
    controlSuffix: 'delay',
    meaning: '对话中至少已有多少条消息时，这个条目才可以生效。',
    defaultValue: '留空（无延迟）',
    validRange: '留空，或 0–999999',
  },
  role: {
    controlSuffix: 'role',
    meaning: '决定条目内容在对话上下文中以哪种消息身份出现。',
    defaultValue: '系统',
    validRange: '系统、用户或助手',
  },
  outlet: {
    controlSuffix: 'outlet',
    meaning: '选择“指定出口”时，在这里填写接收内容的出口名称。',
    defaultValue: '留空',
    validRange: '留空，或填写出口名称',
  },
  automation: {
    controlSuffix: 'automation',
    meaning: '供支持此功能的应用关联一条自动化规则。',
    defaultValue: '留空',
    validRange: '留空，或填写规则 ID',
  },
  ignoreBudget: {
    controlSuffix: 'ignore-budget',
    meaning: '即使空间不足也尝试加入此条目，可能挤占更多上下文。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchPersona: {
    controlSuffix: 'match-persona',
    meaning: '同时在用户人设中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterDescription: {
    controlSuffix: 'match-character-description',
    meaning: '同时在角色描述中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterPersonality: {
    controlSuffix: 'match-character-personality',
    meaning: '同时在角色性格中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterDepth: {
    controlSuffix: 'match-character-depth',
    meaning: '同时在角色深度提示中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchScenario: {
    controlSuffix: 'match-scenario',
    meaning: '同时在场景内容中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchNotes: {
    controlSuffix: 'match-notes',
    meaning: '同时在作者注释中查找这个条目的关键词。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerNormal: {
    controlSuffix: 'trigger-normal',
    meaning: '允许条目在普通生成事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerContinue: {
    controlSuffix: 'trigger-continue',
    meaning: '允许条目在继续生成事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerImpersonate: {
    controlSuffix: 'trigger-impersonate',
    meaning: '允许条目在用户扮演生成事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerSwipe: {
    controlSuffix: 'trigger-swipe',
    meaning: '允许条目在滑动重试事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerRegenerate: {
    controlSuffix: 'trigger-regenerate',
    meaning: '允许条目在重新生成事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  triggerQuiet: {
    controlSuffix: 'trigger-quiet',
    meaning: '允许条目在静默生成事件中触发。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
} as const satisfies Readonly<Record<string, WorldbookAdvancedFieldMetadata>>;

export type WorldbookAdvancedFieldKey = keyof typeof WORLDBOOK_ADVANCED_FIELD_METADATA;

export function worldbookAdvancedControlId(
  idPrefix: string,
  field: WorldbookAdvancedFieldKey,
): string {
  return `${idPrefix}-${WORLDBOOK_ADVANCED_FIELD_METADATA[field].controlSuffix}`;
}

export function worldbookAdvancedDescriptionId(
  idPrefix: string,
  field: WorldbookAdvancedFieldKey,
): string {
  return `${worldbookAdvancedControlId(idPrefix, field)}-description`;
}
