export type WorldbookAdvancedFieldMetadata = Readonly<{
  controlSuffix: string;
  meaning: string;
  defaultValue: string;
  validRange: string;
}>;

export const WORLDBOOK_ADVANCED_FIELD_METADATA = {
  useProbability: {
    controlSuffix: 'use-probability',
    meaning: '决定条目命中关键词后，是否还要经过激活概率判定。',
    defaultValue: '开启',
    validRange: '开启或关闭',
  },
  probability: {
    controlSuffix: 'probability',
    meaning: '条目通过关键词与其他门禁后，本次实际激活的概率。',
    defaultValue: '100%',
    validRange: '0–100 的整数',
  },
  depth: {
    controlSuffix: 'depth',
    meaning: '插入位置为“指定深度”时，从对话末尾向前计算的注入深度。',
    defaultValue: '4',
    validRange: '0–9999 的整数',
  },
  scanDepth: {
    controlSuffix: 'scan-depth',
    meaning: '限制关键词扫描覆盖的最近消息数量；留空时沿用运行时设置。',
    defaultValue: '留空（沿用运行时）',
    validRange: '留空，或 0–1000 的整数',
  },
  excludeRecursion: {
    controlSuffix: 'exclude-recursion',
    meaning: '阻止本条目的内容成为后续递归扫描的匹配来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  preventRecursion: {
    controlSuffix: 'prevent-recursion',
    meaning: '本条目激活后，不再由它触发新一轮世界书递归。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  delayUntilRecursion: {
    controlSuffix: 'delay-recursion',
    meaning: '控制条目是否等到递归阶段，或指定递归轮次后才允许激活。',
    defaultValue: '不延迟',
    validRange: '不延迟、延迟到递归，或指定至少 2 次',
  },
  delayRecursionCount: {
    controlSuffix: 'delay-recursion-count',
    meaning: '选择“指定递归次数”时，条目最早可以激活的递归轮次。',
    defaultValue: '2',
    validRange: '大于等于 2 的整数',
  },
  selectiveLogic: {
    controlSuffix: 'selective-logic',
    meaning: '选择性匹配开启时，定义主要关键词与次要关键词的组合规则。',
    defaultValue: '任一主要 + 任一次要',
    validRange: '列表中的 4 种组合规则',
  },
  wholeWords: {
    controlSuffix: 'whole-words',
    meaning: '决定关键词是否必须作为完整词语出现；留空时沿用运行时设置。',
    defaultValue: '沿用运行时',
    validRange: '沿用运行时、是或否',
  },
  caseSensitive: {
    controlSuffix: 'case-sensitive',
    meaning: '决定关键词匹配是否区分大小写；留空时沿用运行时设置。',
    defaultValue: '沿用运行时',
    validRange: '沿用运行时、是或否',
  },
  group: {
    controlSuffix: 'group',
    meaning: '把具有相同名称的条目归入同一个激活组；留空表示不分组。',
    defaultValue: '留空',
    validRange: '任意规范化文本，或留空',
  },
  groupWeight: {
    controlSuffix: 'group-weight',
    meaning: '同组条目竞争时使用的相对选择权重。',
    defaultValue: '100',
    validRange: '1–999999 的整数',
  },
  groupOverride: {
    controlSuffix: 'group-override',
    meaning: '允许本条目激活时采用运行时的分组覆盖行为。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  groupScoring: {
    controlSuffix: 'group-scoring',
    meaning: '同组条目竞争时，将关键词匹配结果计入组内评分。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  vectorized: {
    controlSuffix: 'vectorized',
    meaning: '允许支持该能力的运行时使用向量相似度参与匹配。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  sticky: {
    controlSuffix: 'sticky',
    meaning: '条目激活后继续保持有效的对话轮数。',
    defaultValue: '留空（不粘滞）',
    validRange: '留空，或 0–999999 的整数',
  },
  cooldown: {
    controlSuffix: 'cooldown',
    meaning: '条目激活后，再次允许激活前需要等待的对话轮数。',
    defaultValue: '留空（无冷却）',
    validRange: '留空，或 0–999999 的整数',
  },
  delay: {
    controlSuffix: 'delay',
    meaning: '对话开始后，条目首次允许激活前需要等待的轮数。',
    defaultValue: '留空（无延迟）',
    validRange: '留空，或 0–999999 的整数',
  },
  role: {
    controlSuffix: 'role',
    meaning: '指定条目注入上下文时使用的消息角色。',
    defaultValue: '系统',
    validRange: '系统、用户或助手',
  },
  outlet: {
    controlSuffix: 'outlet',
    meaning: '插入位置为“指定出口”时使用的目标出口名称。',
    defaultValue: '留空',
    validRange: '任意规范化文本，或留空',
  },
  automation: {
    controlSuffix: 'automation',
    meaning: '供支持该能力的运行时关联自动化规则；留空表示不关联。',
    defaultValue: '留空',
    validRange: '任意规范化文本，或留空',
  },
  ignoreBudget: {
    controlSuffix: 'ignore-budget',
    meaning: '允许条目绕过普通世界书预算限制，可能增加上下文占用。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchPersona: {
    controlSuffix: 'match-persona',
    meaning: '把用户人设文本纳入本条目的关键词扫描来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterDescription: {
    controlSuffix: 'match-character-description',
    meaning: '把角色描述纳入本条目的关键词扫描来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterPersonality: {
    controlSuffix: 'match-character-personality',
    meaning: '把角色性格纳入本条目的关键词扫描来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchCharacterDepth: {
    controlSuffix: 'match-character-depth',
    meaning: '把角色深度提示纳入本条目的关键词扫描来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchScenario: {
    controlSuffix: 'match-scenario',
    meaning: '把场景文本纳入本条目的关键词扫描来源。',
    defaultValue: '关闭',
    validRange: '开启或关闭',
  },
  matchNotes: {
    controlSuffix: 'match-notes',
    meaning: '把作者注释纳入本条目的关键词扫描来源。',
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
