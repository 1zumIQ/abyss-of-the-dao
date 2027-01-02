import { hasFullBuiltinDlcs } from '@daoyuan/content/workshop-identity';
import { workshopTextHash } from '@daoyuan/domain/entry-patch';
import { workshopWorldbookTitle } from './worldbook';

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
const runtime = '__DaoyuanWorkshopRuntime__';

function originalCall(title: string) {
  return "getwi(null, '" + title + "')";
}

function controller<const EntryId extends string>(entryId: EntryId, keys: WorkshopDirectory[], start: number, baseHash: string) {
  const reads = keys.map(key => {
    const original = 'await ' + originalCall(names[key]);
    return {
      key,
      before: '<%- ' + original + ' -%>',
      after: '<%- (await window.parent.' + runtime + '?.directories?.' + key + '?.()) ?? (' + warn + ', ' + original + ') -%>',
    };
  });
  const range = start + ',' + reads.length;
  const diff = ['@@ -' + range + ' +' + range + ' @@', ...reads.map(read => '-' + read.before), ...reads.map(read => '+' + read.after), ''].join('\n');
  return { entryId, reads, textPatch: { baseHash, diff } };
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

// Only the tokens in the reviewed reads. Keep literals, identifiers, EJS
// delimiters and compound operators intact. Never execute an edited template.
// Consume quoted strings and comments whole: a getwi example in a note is inert.
const token = /<%-|-%>|\?\.|\?\?|[\w$]+|\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\S/gu;
const allReads = workshopDirectoryController.controllers.flatMap(({ reads }) => reads);
const patterns = allReads.map(read => ({ read, tokens: read.after.match(token)! }));
// A direct call can have more arguments after the directory title.
const originalPrefixes = Object.values(names).map(title => originalCall(title).match(token)!.slice(0, -1));

function matchesAt(parts: readonly string[], expected: readonly string[], start: number) {
  return expected.every((wanted, i) => {
    const actual = parts[start + i];
    return actual === wanted || (actual !== undefined && /^["']/u.test(wanted) && /^["'`]/u.test(actual)
      && actual.slice(1, -1) === wanted.slice(1, -1));
  });
}

function skipPadding(text: string, index: number, step: 1 | -1) {
  while (index >= 0 && index < text.length && /[^\S\r\n\u2028\u2029]|\u200b/u.test(text[index]!)) index += step;
  return index;
}

/**
 * Compare the label of an injection entry already located by its native ID.
 * The captured name remains unchanged for writes and readback.
 */
export function matchesInjectionName(name: string, expected: string) {
  return name === expected || name.slice(skipPadding(name, 0, 1), skipPadding(name, name.length - 1, -1) + 1) === expected;
}

export function matchesDirectoryTitle(kind: WorkshopDirectory, name: string) {
  return matchesInjectionName(workshopWorldbookTitle(name), names[kind]);
}

function atLineEdge(body: string, index: number, step: 1 | -1) {
  const edge = skipPadding(body, index, step);
  return edge < 0 || edge === body.length || /[\r\n\u2028\u2029]/u.test(body[edge]!);
}

function hasOriginalRead(tokens: readonly string[]) {
  const parts = tokens.filter(part => !part.startsWith('//') && !part.startsWith('/*'));
  return parts.some((part, i) => part === 'getwi' && originalPrefixes.some(prefix => {
    const end = parts[i + prefix.length];
    return (end === ')' || end === ',') && matchesAt(parts, prefix, i);
  }));
}

/** Other EJS tags and local notes may stay. Count even inline and cross-directory reads. */
function inspectReads(body: string, required = allReads): DirectoryControllerState {
  if (!body.includes(runtime)) return { status: 'changed' };
  const seen = new Set<WorkshopDirectory>();
  let valid = true;
  let cursor = 0;
  while (cursor < body.length) {
    const start = body.indexOf('<%', cursor);
    if (start < 0) break;
    const close = body.indexOf('%>', start + 2);
    if (close < 0) break;
    cursor = close + 2;
    if (body[start + 2] === '#' || body[start + 2] === '%') continue;
    const tag = body.slice(start, cursor);
    if (!tag.includes(runtime) && !tag.includes('getwi')) continue;
    let read = allReads.find(item => item.after === tag);
    if (!read) {
      const parts = tag.match(token)!;
      if (!parts.includes(runtime) || !parts.includes('directories')) {
        if (hasOriginalRead(parts)) valid = false;
        continue;
      }
      read = patterns.find(({ tokens }) => parts.length === tokens.length && matchesAt(parts, tokens, 0))?.read;
    }
    if (!read) {
      valid = false;
      continue;
    }
    if (!required.includes(read) || seen.has(read.key)
      || !atLineEdge(body, start - 1, -1) || !atLineEdge(body, cursor, 1)) valid = false;
    seen.add(read.key);
  }
  if (!seen.size) return { status: 'changed' };
  return valid && seen.size === required.length ? { status: 'edited' } : { status: 'incomplete', seen };
}

/** A reviewed read is evidence of injection even without installation records. */
export function readsWorkshopDirectories(content: string): boolean {
  return content.includes('<%-') && inspectReads(content).status !== 'changed';
}

export function hasWorkshopDirectoryReads(content: unknown, reads: DirectoryController['reads']) {
  if (!content || typeof content !== 'object' || !('worldbook' in content)) return false;
  const book = content.worldbook;
  return !!book && typeof book === 'object' && 'content' in book && typeof book.content === 'string'
    && inspectReads(book.content, reads).status === 'edited';
}

/**
 * What a controller's body proves. `injected` and `edited` both hold every
 * signed read exactly once, so the directories come from the Tavern runtime;
 * only `injected` is otherwise the card's own body. `original` is that body
 * without any read, and `changed` holds none. An incomplete controller
 * still calls the runtime for the reads we saw. Preserve those filters.
 * The published body is known by the hash each signed patch states for it.
 */
export type DirectoryControllerState =
  | Readonly<{ status: 'injected' | 'edited' | 'original' | 'changed' }>
  | Readonly<{ status: 'incomplete'; seen: ReadonlySet<WorkshopDirectory> }>;

export function directoryControllerState(body: string, { reads, textPatch }: DirectoryController): DirectoryControllerState {
  // Only exact published bytes authorize recovery, even when formatted reads work.
  let original = body;
  let restored = 0;
  for (const { before, after } of reads) {
    original = original.replace(after, () => {
      restored++;
      return before;
    });
  }
  if (workshopTextHash(original) !== textPatch.baseHash) return inspectReads(body, reads);
  if (!restored) return { status: 'original' };
  return restored === reads.length ? { status: 'injected' } : inspectReads(body, reads);
}
