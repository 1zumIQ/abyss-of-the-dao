import { hasFullBuiltinDlcs } from '@daoyuan/content/workshop-identity';
import { workshopTextHash } from '@daoyuan/domain/entry-patch';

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

function controller<const EntryId extends string>(entryId: EntryId, keys: WorkshopDirectory[], start: number, baseHash: string) {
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

type DirectoryController = ReturnType<typeof controller>;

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

/** Whether an entry holds a signed controller read, which proves neither that its controller works nor who wrote it. */
export function readsWorkshopDirectories(content: string): boolean {
  return workshopDirectoryController.controllers.some(({ reads }) => reads.some(({ after }) => content.includes(after)));
}

function hasDirectoryReads(body: string, reads: DirectoryController['reads']) {
  // EJS also runs inline tags. Count reads across the whole body, then allow
  // only whitespace around the single signed tag on its line.
  return reads.every(({ before, after }) => {
    const start = body.indexOf(after);
    if (start === -1 || body.includes(before) || body.includes(after, start + after.length)) return false;
    const lineStart = body.lastIndexOf('\n', start) + 1;
    const lineEnd = body.indexOf('\n', start + after.length);
    return body.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim() === after;
  });
}

export function hasWorkshopDirectoryReads(content: unknown, reads: DirectoryController['reads']) {
  if (!content || typeof content !== 'object' || !('worldbook' in content)) return false;
  const book = content.worldbook;
  return !!book && typeof book === 'object' && 'content' in book && typeof book.content === 'string'
    && hasDirectoryReads(book.content, reads);
}

/**
 * What a controller's body proves. `injected` and `edited` both hold every
 * signed read exactly once, so the directories come from the Tavern runtime;
 * only `injected` is otherwise the card's own body. `original` is that body
 * without any read, `incomplete` holds some read, and `changed` holds none.
 * The published body is known by the hash each signed patch states for it.
 */
export type DirectoryControllerState = 'injected' | 'edited' | 'original' | 'incomplete' | 'changed';

export function directoryControllerState(body: string, { reads, textPatch }: DirectoryController): DirectoryControllerState {
  const original = reads.reduce((text, { before, after }) => text.replace(after, () => before), body);
  const published = workshopTextHash(original) === textPatch.baseHash;
  if (hasDirectoryReads(body, reads)) return published ? 'injected' : 'edited';
  if (published && original === body) return 'original';
  return readsWorkshopDirectories(body) ? 'incomplete' : 'changed';
}
