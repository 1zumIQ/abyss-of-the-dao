import { hasFullBuiltinDlcs } from '@daoyuan/content/workshop-identity';

const names = {
  factions: '玄天界主要势力与组织',
  characters: '玄天界关键人物',
  immortalCharacters: '仙界关键人物',
} as const;
export type WorkshopDirectory = keyof typeof names;

/** A controlled name without exactly one row of its own, and the 1-based lines that list it. */
export type DirectoryRowIssue = Readonly<{ name: string; lines: readonly number[] }>;

// Embedded in the signed template because fallback also runs without the Scripts bundle.
const fallbackNotice = {
  en: 'Workshop directory filtering is unavailable. Disabled entries may appear in the prompt.',
  zh: '创意工坊目录过滤不可用，已关闭的条目可能出现在提示词中。',
} satisfies Record<'en' | 'zh', string>;
const warn = 'window.parent.toastr?.warning?.(window.parent.navigator?.language?.startsWith("zh") ? '
  + JSON.stringify(fallbackNotice.zh) + ' : ' + JSON.stringify(fallbackNotice.en) + ', undefined, {preventDuplicates:true})';

function controller(entryId: string, keys: WorkshopDirectory[], start: number, baseHash: string) {
  const reads = keys.map(key => {
    const original = "await getwi(null, '" + names[key] + "')";
    return {
      before: '<%- ' + original + ' -%>',
      after: "<%- (await window.parent.__DaoyuanWorkshopRuntime__?.directories?." + key + "?.()) ?? (" + warn + ", " + original + ") -%>",
    };
  });
  const range = start + ',' + reads.length;
  const diff = ['@@ -' + range + ' +' + range + ' @@', ...reads.map(read => '-' + read.before), ...reads.map(read => '+' + read.after), ''].join('\n');
  return { entryId, keys, reads, textPatch: { baseHash, diff } };
}

/** The reviewed controller reads shared by the publisher, preview and host. */
export const workshopDirectoryController = {
  names,
  controllers: [
    controller('daoyuan.worldbook.内容控制开关_玄天界_二选一', ['factions', 'characters'], 2,
      'sha256:db5f6d6b1fdac29a55d6ab7e4a38abd0df409ca57972417b7a3fc7e1c34e8d36'),
    controller('daoyuan.worldbook.内容控制开关_仙界_二选一', ['immortalCharacters'], 6,
      'sha256:6ce6a5289ef65fc19f5e1cdc5358fa1c0254008459fb0a5d762ddfb0d8b1ff43'),
  ],
} as const;

export function directoryControllersFor(version: string) {
  return hasFullBuiltinDlcs(version) ? workshopDirectoryController.controllers : [];
}

/** Whether an entry holds a signed controller read, so its directories come from the Tavern runtime. */
export function readsWorkshopDirectories(content: string): boolean {
  return workshopDirectoryController.controllers.some(({ reads }) => reads.some(({ after }) => content.includes(after)));
}

export function hasWorkshopDirectoryReads(content: unknown, reads: ReturnType<typeof controller>['reads']) {
  if (!content || typeof content !== 'object' || !('worldbook' in content)) return false;
  const book = content.worldbook;
  if (!book || typeof book !== 'object' || !('content' in book) || typeof book.content !== 'string') return false;
  const lines = book.content.split(/\r?\n/u);
  return reads.every(({ before, after }) => !lines.includes(before) && lines.filter(line => line === after).length === 1);
}
