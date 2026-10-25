import { defineMessages, translate } from '@daoyuan/i18n/core';
import type { z } from 'zod';

/** Player-facing copy for opening rule codes. Rules emit codes; consumers translate at render time. */
export const openingIssueMessages = defineMessages({
  en: {
    protagonistNameRequired: 'Enter your character’s name.',
    spiritRootRollRequired: 'Roll spirit roots in this mode.',
    spiritRootRerollRequired: 'Roll spirit roots again after changing mode.',
    spiritRootRollMissing: 'Roll spirit roots before starting.',
    realmUnavailable: 'Choose a realm available in this mode.',
    realmReset: 'Realm reset to this mode’s starting realm.',
    manualFortunesUnavailable: 'Use fortune rolls in this mode.',
    companionsUnavailable: 'Companions are unavailable in this mode.',
    addingCompanionsUnavailable: 'Switch to Easy mode to add companions.',
    editingCompanionsUnavailable: 'Switch to Easy mode to edit companions.',
    companionSelectionRequired: 'Select a companion first.',
    fieldTargetMismatch: 'This preset does not apply to the selected character.',
    duplicateEffectiveFortunes: 'Each fortune must have a different name.',
    openingTextEmpty: 'Enter the opening text.',
    openingTextTooLong: 'Keep the opening text within 16,384 characters.',
    openingTextHtml: 'Remove HTML and variable controls from the opening text.',
    openingTextCodeFence: 'Remove code blocks from the opening text.',
    openingTextVariableControls: 'Remove variable controls and creator placeholders from the opening text.',
    openingTextCreatorPlaceholder: 'Remove creator placeholders from the opening text.',
    fixedOpeningFormat: 'Use plain text or basic Markdown for a fixed opening.',
    malformedText: 'Re-enter this text to remove unsupported characters.',
    unsafeName: 'Choose another name.',
    duplicateTechniqueName: 'Technique names must be unique.',
    duplicateFortuneName: 'Fortune names must be unique.',
    duplicateCompanionName: 'Companion names must be unique.',
    emptyPartialPreset: 'Select at least one field or add an item.',
    presetTooLarge: 'The preset is too large. Shorten text or remove items.',
    contentTooLong: 'Content exceeds a length or quantity limit.',
    invalidContent: 'Check this field’s format and try again.',
    spiritRootRollsExhausted: 'No spirit root rolls remain.',
    fortuneRollsExhausted: 'No fortune rolls remain.',
    customSelectionActive: 'Turn off Free selection to roll fortunes.',
    customSelectionUnavailable: 'Free selection is unavailable in this mode.',
    fortuneUnavailable: 'This fortune is unavailable. Choose another.',
    cheatUnavailable: 'Defy fate is unavailable in Hard mode.',
    invalidSpiritRootRolls: 'The spirit root result could not be verified. Check your draft.',
    fortuneRollLimitExceeded: 'The fortune roll limit has been exceeded.',
    trueFortunesUnavailable: 'True fortunes are unavailable in Hard mode.',
    unverifiedFortuneCandidates: 'The fortune results could not be verified. Check your draft.',
    duplicateFortuneCandidates: 'The fortune results contain duplicates. Check your draft.',
    heavyRequiresEro: 'Enable Intimacy fortune before adding extreme content.',
    selectionOutsideCandidates: 'Choose fortunes from the current roll results.',
    tooManySelectedPerCategory: 'Select at most one fortune per category.',
    fortuneOutsideSourceCard: 'Choose fortunes from the current character card.',
    trueFortuneOutsideRandomRange: 'This true fortune is unavailable in the current roll.',
    spiritRootNotOriginal: 'Use a spirit root from the original rolls.',
  },
  zh: {
    protagonistNameRequired: '请填写人物姓名。',
    spiritRootRollRequired: '当前模式需要抽取灵根。',
    spiritRootRerollRequired: '切换模式后需要重新抽取灵根。',
    spiritRootRollMissing: '请先抽取灵根再开始游戏。',
    realmUnavailable: '请选择当前模式支持的境界。',
    realmReset: '境界已重置为当前模式的初始境界。',
    manualFortunesUnavailable: '当前模式需要抽取气运。',
    companionsUnavailable: '当前模式不能添加道侣。',
    addingCompanionsUnavailable: '请切换到简单模式后添加道侣。',
    editingCompanionsUnavailable: '请切换到简单模式后编辑道侣。',
    companionSelectionRequired: '请先选择一位道侣。',
    fieldTargetMismatch: '此预设不适用于所选人物。',
    duplicateEffectiveFortunes: '气运名称不能重复。',
    openingTextEmpty: '请填写开场正文。',
    openingTextTooLong: '开场正文不能超过 16,384 字。',
    openingTextHtml: '请移除开场正文中的 HTML 和变量控制内容。',
    openingTextCodeFence: '请移除开场正文中的代码块。',
    openingTextVariableControls: '请移除开场正文中的变量控制内容和创建器占位符。',
    openingTextCreatorPlaceholder: '请移除开场正文中的创建器占位符。',
    fixedOpeningFormat: '固定开场请使用纯文本或基础 Markdown。',
    malformedText: '请重新输入此处文本，去掉不受支持的字符。',
    unsafeName: '请换一个名称。',
    duplicateTechniqueName: '功法名称不能重复。',
    duplicateFortuneName: '气运名称不能重复。',
    duplicateCompanionName: '道侣名称不能重复。',
    emptyPartialPreset: '请勾选至少一项内容，或添加条目。',
    presetTooLarge: '预设内容过大，请缩短文本或减少条目。',
    contentTooLong: '内容超过长度或数量上限。',
    invalidContent: '请检查此项内容的格式后重试。',
    spiritRootRollsExhausted: '灵根抽取次数已用完。',
    fortuneRollsExhausted: '气运抽取次数已用完。',
    customSelectionActive: '请先关闭“自由选择”再抽取气运。',
    customSelectionUnavailable: '当前模式不能自由选择气运。',
    fortuneUnavailable: '此气运暂不可选，请选择其他气运。',
    cheatUnavailable: '困难模式不能使用“逆天改命”。',
    invalidSpiritRootRolls: '无法确认灵根抽取结果，请检查草稿。',
    fortuneRollLimitExceeded: '已超过气运抽取次数上限。',
    trueFortunesUnavailable: '困难模式不能选择真气运。',
    unverifiedFortuneCandidates: '无法确认气运抽取结果，请检查草稿。',
    duplicateFortuneCandidates: '气运抽取结果重复，请检查草稿。',
    heavyRequiresEro: '请先开启“合欢气运”，再开启重口扩展。',
    selectionOutsideCandidates: '请从本次抽取结果中选择气运。',
    tooManySelectedPerCategory: '每类气运最多选择一项。',
    fortuneOutsideSourceCard: '请选择当前角色卡中的气运。',
    trueFortuneOutsideRandomRange: '本次抽取不能选择此真气运。',
    spiritRootNotOriginal: '请使用原版抽取获得的灵根。',
  },
});

export type OpeningIssueCode = keyof typeof openingIssueMessages.en;

/** A rule violation thrown by opening operations; `code` is the display contract. */
export class OpeningRuleError extends Error {
  readonly code: OpeningIssueCode;

  constructor(code: OpeningIssueCode, options?: ErrorOptions) {
    super(translate(openingIssueMessages, 'en', code), options);
    this.name = 'OpeningRuleError';
    this.code = code;
  }
}

/** Zod refinement params that tag a schema issue with its opening code. */
export function openingIssueParams(code: OpeningIssueCode): { params: { openingIssue: OpeningIssueCode } } {
  return { params: { openingIssue: code } };
}

/** Reads the opening code from a schema issue, falling back to a generic length or format code. */
export function openingSchemaIssueCode(issue: z.core.$ZodIssue): OpeningIssueCode {
  const code: unknown = issue.code === 'custom' ? issue.params?.openingIssue : undefined;
  if (typeof code === 'string' && Object.hasOwn(openingIssueMessages.en, code)) return code as OpeningIssueCode;
  return issue.code === 'too_big' ? 'contentTooLong' : 'invalidContent';
}
