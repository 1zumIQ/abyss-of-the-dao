import { describe, expect, it } from 'vitest';

import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_PROMPT_VERSION,
  TERM_SUMMARY_SYSTEM_PROMPT,
} from './term-summary-prompt';

describe('TERM_SUMMARY_SYSTEM_PROMPT', () => {
  it('frames summaries as spoiler-safe Tavern inline keyword hints', () => {
    const goodExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 好例子：')[1]?.split('## 坏例子：')[0] ?? '';
    const badExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 坏例子：')[1] ?? '';

    expect(TERM_SUMMARY_PROMPT_VERSION).toBe(2);
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('Tavern 聊天正文中被高亮');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('用户悬停或点击高亮词');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('修仙 RP 语气');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('不要从创作者、设定维护者或 wiki 编写者角度写');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('不得透露隐藏或真实身份');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('不臆测当前事件');
    expect(goodExamples).toContain('死亡 -> 修行途中身死多难挽回，贸然涉险前应先准备退路。');
    expect(goodExamples).not.toContain('死亡 -> 无主角光环庇护，死亡通常不可逆。');

    expect(badExamples).toContain('死亡 -> 无主角光环庇护，死亡通常不可逆。');
    expect(badExamples).toContain('功法生成 -> 按品阶、本源与用途创设功法神通。');
    expect(badExamples).toContain('表面温顺，实则另有不可告人的真实身份');
  });

  it('uses the same maximum length as the quality gate', () => {
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain(
      `summary 最多 ${MAX_TERM_SUMMARY_CHARS} 个 Unicode 字符`,
    );
    expect(TERM_SUMMARY_SYSTEM_PROMPT).not.toContain('summary 最多 64 个 Unicode 字符');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('角色摘要通常以 20–32 字为目标');
    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('lore/机制摘要通常以 22–36 字为目标');
  });

  it('guides rule and mechanism summaries toward content instead of title expansion', () => {
    const goodExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 好例子：')[1]?.split('## 坏例子：')[0] ?? '';
    const badExamples = TERM_SUMMARY_SYSTEM_PROMPT.split('## 坏例子：')[1] ?? '';

    expect(TERM_SUMMARY_SYSTEM_PROMPT).toContain('规则、机制类摘要要优先概括内容本身');
    expect(goodExamples).toContain('机遇 -> 偶然所得的修行契机，通常伴随风险、试炼或相应代价。');
    expect(goodExamples).toContain('黑暗森林 -> 陌生修士往往先试探与防备，信任通常需要付出代价才能建立。');
    expect(goodExamples).not.toContain('机遇 -> 角色获得机缘并承担代价的叙事机制。');
    expect(goodExamples).not.toContain('黑暗森林 -> 修仙界陌生修士互疑求生的残酷法则');

    expect(badExamples).toContain('机遇 -> 角色获得机缘并承担代价的叙事机制。');
    expect(badExamples).toContain('黑暗森林 -> 修仙界陌生修士互疑求生的残酷法则。');
  });
});
