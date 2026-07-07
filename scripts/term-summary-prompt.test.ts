import { TERM_SUMMARY_SYSTEM_PROMPT } from './term-summary-prompt';

describe('TERM_SUMMARY_SYSTEM_PROMPT', () => {
  it('guides rule and mechanism summaries toward content instead of title expansion', () => {
    const goodExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 好例子：')[1]?.split('## 坏例子：')[0] ?? '';
    const badExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 坏例子：')[1] ?? '';

    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('规则、机制类摘要要优先概括内容本身');
    expect(goodExamples).toContain('机遇 -> 偶得机缘常伴随风险、试炼或等价代价。');
    expect(goodExamples).toContain('黑暗森林 -> 陌生修士多先防备试探，信任需代价建立。');
    expect(goodExamples).not.toContain('机遇 -> 角色获得机缘并承担代价的叙事机制。');
    expect(goodExamples).not.toContain('黑暗森林 -> 修仙界陌生修士互疑求生的残酷法则');

    expect(badExamples).toContain('机遇 -> 角色获得机缘并承担代价的叙事机制。');
    expect(badExamples).toContain('黑暗森林 -> 修仙界陌生修士互疑求生的残酷法则。');
  });
});
