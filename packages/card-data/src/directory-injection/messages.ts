import { defineMessages, translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';

import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';

/**
 * What keeps the directories from being filtered, and the one step that fixes it. Chat, configuration and Repair share
 * them. `{directories}` names the entries by the title and UID the card gives them.
 */
const messages = defineMessages({
  en: {
    'card-unrecognized': 'Workshop doesn’t recognize this card, so it can’t filter its faction and character directories. If you renamed the card, restore its original name.',
    'card-unsupported': 'The primary worldbook reads directories from Workshop, which this card version doesn’t support, so disabled factions or characters may appear in the prompt. Use the primary worldbook that came with this card.',
    'ownership-ambiguous': 'Workshop can’t tell which Workshop worldbook belongs to this character, so disabled factions or characters may appear in the prompt. Choose one in Workshop under Settings › Migration › Repair.',
    'managed-worldbook-missing': 'This character has no Workshop worldbook, but its primary worldbook reads directories from Workshop, so disabled factions or characters may appear in the prompt. Check that this is the right character. If its Workshop worldbook is in another Tavern or a backup, move it here and link it first.',
    'managed-worldbook-unbound': 'This character’s Workshop worldbook isn’t linked, so disabled factions or characters may appear in the prompt. In Workshop, open Settings › Migration › Repair and select Restore link.',
    'injection-unrecorded': 'This character’s Workshop worldbook has no complete Workshop Injection record, so disabled factions or characters may appear in the prompt.',
    'primary-worldbook-missing': 'This character’s primary worldbook can’t be found, so its directories can’t be filtered. Link it again in Tavern.',
    'controller-missing': 'The primary worldbook has no controller for {directories}, or has it twice, so disabled factions or characters may appear in the prompt. Restore the entry from the card’s own worldbook.',
    'controller-original': 'The controller for {directories} is back to the card’s original, likely after the card was imported again, so disabled factions or characters may appear in the prompt.',
    'controller-changed': 'The controller for {directories} was edited and no longer reads from Workshop, so disabled factions or characters may appear in the prompt.',
    'controller-incomplete': 'The controller for {directories} has missing, duplicate or modified reads, so duplicate or disabled entries may appear in the prompt.',
    'entry-missing': 'The primary worldbook has no entry for {directories}, so that directory can’t be filtered. Restore it in Tavern from the card’s own worldbook.',
    'entry-repeated': 'The primary worldbook has more than one entry for {directories}, so disabled factions or characters may appear in the prompt. Keep one of them in Tavern.',
    'entry-retitled': 'The entry for {directories} has another title in the primary worldbook, so disabled factions or characters may appear in the prompt. Change its title back in Tavern.',
    'rows-invalid': '{directories} has missing or repeated lines, so disabled factions or characters may appear in the prompt.',
    directory: '“{title}” (UID {uid})',
    separator: ', ',
    unrecoverable: 'The primary worldbook mixes these reads with other edits, so Workshop doesn’t recover it automatically. Adding Workshop Injection on the configuration page replaces edits to the directory controllers.',
    plan: 'To recover, open the configuration page in Workshop, review the changes and save.',
    check: 'Open Checks on the configuration page in Workshop to restore the entry.',
  },
  zh: {
    'card-unrecognized': '工坊无法识别此角色卡，因此无法过滤势力和人物目录。如果修改过角色卡名称，请恢复原名。',
    'card-unsupported': '主世界书从工坊读取目录，但当前角色卡版本不支持此功能，已关闭的势力或人物可能出现在提示词中。请改用此角色卡自带的主世界书。',
    'ownership-ambiguous': '无法确定哪本工坊世界书属于当前角色，已关闭的势力或人物可能出现在提示词中。请在工坊的「设置 › 迁移 › 修复」中选择一本。',
    'managed-worldbook-missing': '当前角色没有工坊世界书，但主世界书仍从工坊读取目录，已关闭的势力或人物可能出现在提示词中。请先确认角色是否正确；如果原工坊世界书在其他酒馆或备份中，请先将其迁移过来并关联。',
    'managed-worldbook-unbound': '当前角色的工坊世界书未关联，已关闭的势力或人物可能出现在提示词中。请在工坊的「设置 › 迁移 › 修复」中选择「恢复关联」。',
    'injection-unrecorded': '当前角色的工坊世界书缺少完整的创意工坊注入记录，已关闭的势力或人物可能出现在提示词中。',
    'primary-worldbook-missing': '找不到当前角色的主世界书，无法过滤目录。请在酒馆中重新关联。',
    'controller-missing': '主世界书缺少{directories}的控制条目，或存在重复条目，已关闭的势力或人物可能出现在提示词中。请从角色卡自带的世界书中恢复该条目。',
    'controller-original': '{directories}的控制条目已变回角色卡原文，可能是重新导入角色卡所致，已关闭的势力或人物可能出现在提示词中。',
    'controller-changed': '{directories}的控制条目被修改，不再从工坊读取目录，已关闭的势力或人物可能出现在提示词中。',
    'controller-incomplete': '{directories}的控制条目有缺失、重复或改动的读取，提示词中可能出现重复或已关闭的内容。',
    'entry-missing': '主世界书中没有{directories}条目，无法过滤该目录。请在酒馆中从角色卡自带的世界书恢复它。',
    'entry-repeated': '主世界书中有多个{directories}条目，已关闭的势力或人物可能出现在提示词中。请在酒馆中只保留一个。',
    'entry-retitled': '主世界书中{directories}条目的标题已被修改，已关闭的势力或人物可能出现在提示词中。请在酒馆中改回原标题。',
    'rows-invalid': '{directories}有缺失或重复的行，已关闭的势力或人物可能出现在提示词中。',
    directory: '「{title}」（UID {uid}）',
    separator: '、',
    unrecoverable: '主世界书中的工坊读取代码夹杂其他改动，因此不会自动恢复。在配置页添加创意工坊注入会覆盖对目录控制条目的改动。',
    plan: '如需恢复，请打开工坊的配置页，检查更改后保存。',
    check: '请打开工坊配置页的「检查」，还原该条目。',
  },
});

/** The step a surface away from the configuration page adds, where only that page has the plan or the entry's check. */
function pageStep({ reason, recovery }: DirectoryInjectionStatus) {
  // Restore link is part of its own reason, because no plan offers it.
  if (recovery === 'record' || recovery === 'restore') return 'plan';
  return reason === 'controller-changed' || reason === 'controller-incomplete' || reason === 'rows-invalid' ? 'check' : null;
}

/** Null while every directory is filtered. The configuration page shows the plan and the checks itself, so it names no way there. */
export function describeDirectoryInjection(
  status: DirectoryInjectionStatus,
  locale: Locale,
  { onConfigurationPage = false }: Readonly<{ onConfigurationPage?: boolean }> = {},
): string | null {
  const { reason, recovery, affected } = status;
  if (reason === null) return null;
  const text = (key: keyof typeof messages.en, params?: MessageParameters) => translate(messages, locale, key, params);
  const parts = [text(reason, { directories: affected.map(directory => text('directory', directory)).join(text('separator')) })];
  if (recovery === null && (reason === 'managed-worldbook-missing' || reason === 'injection-unrecorded')) parts.push(text('unrecoverable'));
  const step = onConfigurationPage ? null : pageStep(status);
  if (step) parts.push(text(step));
  return parts.join(locale === 'zh' ? '' : ' ');
}
