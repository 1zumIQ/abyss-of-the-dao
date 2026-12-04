import { loreTermLink } from '@daoyuan/content/terms/domain';
import { wikiEntryContentSchema } from '@daoyuan/content/wiki-dataset/entry-content';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';

/** The alias two Lore entries of one Workshop package share; a body that mentions it opens a candidate card. */
export const sharedLoreAlias = '青木';

/** Category cases: 38 consecutive characters, well within the category limit, and a short one. */
const aliasCategories = {
  long: '东极青木域外海之滨上古遗留阵法与灵脉交汇处所衍生的诸般秘境禁地及洞天福地考略',
  short: '阵法',
} as const;
export type AliasCategory = keyof typeof aliasCategories;

export function isAliasCategory(value: string | null): value is AliasCategory {
  return value !== null && Object.hasOwn(aliasCategories, value);
}

function workshopLoreEntry(id: string, text: { title: string; category: string }) {
  const content = wikiEntryContentSchema.parse({
    kind: 'lore',
    ...text,
    aliases: [sharedLoreAlias],
    keywords: [],
    summary: '',
    body: '',
  });
  if (content.kind !== 'lore') throw new TypeError('Expected a Lore entry');
  const href = workshopEntryPath('lore', id);
  return {
    title: content.title,
    category: content.category,
    href,
    link: loreTermLink(href, { title: content.title, category: content.category, keys: content.aliases }),
  };
}

/**
 * The package's Lore entries, as a Workshop body links them. The card opens on
 * the first, whose category the case chooses; the second keeps a short one.
 */
export function sharedAliasEntries(category: AliasCategory) {
  return [
    workshopLoreEntry('workshop:0b6e3c1a-5d2f-4a8e-9c71-3f4d2b1a0e81', { title: '青木古阵', category: aliasCategories[category] }),
    workshopLoreEntry('workshop:f2a9d7c4-1e6b-4c3d-8a5f-6b7e8d9c0a12', { title: '青木灵脉', category: '地点' }),
  ] as const;
}
