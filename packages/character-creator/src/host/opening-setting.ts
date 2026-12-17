import { openingFortunes } from '../opening-fortunes';
import type { OpeningSettingEntry } from '../persistence/contracts';
import {
  getOpeningEffectiveSpiritRoot,
} from '@daoyuan/rules/opening';
import {
  type OpeningDraft,
} from '@daoyuan/domain/opening/draft';

function fields(entries: readonly (readonly [string, string | number | undefined])[]): string {
  return entries.filter(([, value]) => value !== undefined && String(value).trim() !== '')
    .map(([label, value]) => `${label}: ${value}`).join('\n');
}

/** Editable native worldbook entries; generation joins these same bodies. */
export function createOpeningSettingEntries(draft: OpeningDraft, coreVersion?: string): OpeningSettingEntry[] {
  const hero = draft.protagonist;
  const entries: OpeningSettingEntry[] = [{
    comment: `${hero.name}-人物设定`,
    content: `【${hero.name}的开局人物设定】\n${fields([
      ['姓名', hero.name], ['性别', hero.gender], ['种族', hero.race],
      ['容貌', hero.appearance], ['身份', hero.identity], ['修为', hero.realm],
      ['灵根', getOpeningEffectiveSpiritRoot(draft)],
    ])}`,
  }];
  for (const item of hero.techniques) {
    entries.push({
      comment: `${hero.name}-功法设定-${item.name}`,
      content: [`【${hero.name}的主修功法-${item.name}】`, fields([
        ['类型', item.type], ['境界', item.realm], ['熟练度', item.proficiency],
      ]), item.description].filter(Boolean).join('\n'),
    });
  }
  for (const item of openingFortunes(draft, coreVersion)) {
    entries.push({
      comment: `${hero.name}-气运命格-${item.name}`,
      content: `【${hero.name}的天道气运-${item.name}】${item.description ? `\n${item.description}` : ''}`,
    });
  }
  for (const companion of draft.companions) {
    entries.push({ comment: `天命道侣-${companion.name}`, content: `【user的天定道侣-${companion.name}】\n${fields([
      ['性别', companion.gender], ['种族', companion.race], ['修为', companion.realm],
      ['年龄', companion.age], ['容貌', companion.appearance], ['衣着', companion.clothing],
      ['性情', companion.personality], ['功法能力', companion.abilities], ['羁绊渊源', companion.backstory],
    ])}`.trim() });
  }
  return entries;
}
