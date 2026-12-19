import { BUNDLE_CORE_VERSION } from '@daoyuan/content/workshop-identity';

/** The reviewed controller reads shared by the publisher, preview and host. */
export const workshopDirectoryController = {
  version: BUNDLE_CORE_VERSION,
  entryId: 'daoyuan.worldbook.内容控制开关_玄天界_二选一',
  names: { factions: '玄天界主要势力与组织', characters: '玄天界关键人物' },
} as const;

export type WorkshopDirectory = keyof typeof workshopDirectoryController.names;

// Embedded in the signed template because fallback also runs without the Scripts bundle.
const fallbackNotice = {
  en: 'Workshop directory filtering is unavailable. Disabled entries may appear in the prompt.',
  zh: '创意工坊目录过滤不可用，已关闭的条目可能出现在提示词中。',
} satisfies Record<'en' | 'zh', string>;
const warn = 'window.parent.toastr?.warning?.(window.parent.navigator?.language?.startsWith("zh") ? '
  + JSON.stringify(fallbackNotice.zh) + ' : ' + JSON.stringify(fallbackNotice.en) + ', undefined, {preventDuplicates:true})';

const reads = Object.entries(workshopDirectoryController.names).map(([key, name]) => {
  const original = "await getwi(null, '" + name + "')";
  return {
    before: '<%- ' + original + ' -%>',
    after: "<%- (await window.parent.__DaoyuanWorkshopRuntime__?.directories?." + key + "?.()) ?? (" + warn + ", " + original + ") -%>",
  };
});

export const workshopDirectoryPatch = {
  baseVersion: workshopDirectoryController.version,
  baseHash: 'sha256:db5f6d6b1fdac29a55d6ab7e4a38abd0df409ca57972417b7a3fc7e1c34e8d36',
  diff: ['@@ -2,2 +2,2 @@', ...reads.map(read => '-' + read.before), ...reads.map(read => '+' + read.after), ''].join('\n'),
};

export function hasWorkshopDirectoryReads(content: unknown) {
  if (!content || typeof content !== 'object' || !('worldbook' in content)) return false;
  const book = content.worldbook;
  if (!book || typeof book !== 'object' || !('content' in book) || typeof book.content !== 'string') return false;
  const lines = book.content.split(/\r?\n/u);
  return reads.every(({ before, after }) => !lines.includes(before) && lines.filter(line => line === after).length === 1);
}
