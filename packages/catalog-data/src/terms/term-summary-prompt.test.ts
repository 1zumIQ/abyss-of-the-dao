import { describe, expect, it } from 'vitest';

import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_SYSTEM_PROMPT,
} from './term-summary-prompt';

describe('TERM_SUMMARY_SYSTEM_PROMPT', () => {
  it('frames summaries for Tavern RP term jumps instead of wiki authors', () => {
    const goodExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 好例子：')[1]?.split('## 坏例子：')[0] ?? '';
    const badExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 坏例子：')[1] ?? '';

    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('酒馆 RP 文本里的跳转词条');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('读者是正在 RP 角色卡的用户');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('不要从创作者、设定维护者或 wiki 编写者角度写');
    expect(goodExamples).toContain('死亡 -> 身死多难挽回，行险前需留好退路。');
    expect(goodExamples).not.toContain('死亡 -> 无主角光环庇护，死亡通常不可逆。');

    expect(badExamples).toContain('死亡 -> 无主角光环庇护，死亡通常不可逆。');
    expect(badExamples).toContain('功法生成 -> 按品阶、本源与用途创设功法神通。');
  });

  it('uses the same maximum length as the quality gate', () => {
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain(
      `summary 最多 ${MAX_TERM_SUMMARY_CHARS} 个 Unicode 字符`,
    );
    expect(TERM_SUMMARY_SYSTEM_PROMPT).not.toContain('summary 最多 64 个 Unicode 字符');
  });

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
