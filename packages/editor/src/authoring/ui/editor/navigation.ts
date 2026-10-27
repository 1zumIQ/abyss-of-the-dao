import {
  type EditorTextPosition,
} from '@daoyuan/editor/authoring/domain';
import type { DraftEntryV1, DraftEntryV3 } from '@daoyuan/domain/mod-content';

function decodePointer(pointer: string): readonly string[] {
  if (pointer === '') return [];
  return pointer.slice(1).split('/').map((segment) => (
    segment.replaceAll('~1', '/').replaceAll('~0', '~')
  ));
}

const worldbookFieldSuffix = {
  keys: 'keys',
  secondary_keys: 'secondary-keys',
  comment: 'comment',
  content: 'content',
  enabled: 'enabled',
  constant: 'constant',
  selective: 'selective',
  insertion_order: 'order',
  position: 'position',
} as const;

const worldbookExtensionFieldSuffix = {
  position: 'position',
  display_index: 'display-index',
  probability: 'probability',
  useProbability: 'use-probability',
  depth: 'depth',
  selectiveLogic: 'selective-logic',
  outlet_name: 'outlet',
  group: 'group',
  group_override: 'group-override',
  group_weight: 'group-weight',
  prevent_recursion: 'prevent-recursion',
  delay_until_recursion: 'delay-recursion',
  scan_depth: 'scan-depth',
  match_whole_words: 'whole-words',
  use_group_scoring: 'group-scoring',
  case_sensitive: 'case-sensitive',
  automation_id: 'automation',
  role: 'role',
  vectorized: 'vectorized',
  sticky: 'sticky',
  cooldown: 'cooldown',
  delay: 'delay',
  exclude_recursion: 'exclude-recursion',
  ignore_budget: 'ignore-budget',
  match_persona_description: 'match-persona',
  match_character_description: 'match-character-description',
  match_character_personality: 'match-character-personality',
  match_character_depth_prompt: 'match-character-depth',
  match_scenario: 'match-scenario',
  match_creator_notes: 'match-notes',
} as const;

const regexFieldSuffix = {
  scriptName: 'name',
  findRegex: 'find',
  replaceString: 'replace',
  disabled: 'disabled',
  runOnEdit: 'run-edit',
  markdownOnly: 'markdown',
  promptOnly: 'prompt',
  substituteRegex: 'substitute',
  minDepth: 'min-depth',
  maxDepth: 'max-depth',
  trimStrings: 'trim',
} as const;

const scriptFieldSuffix = {
  name: 'name',
  enabled: 'enabled',
  content: 'code',
  info: 'info',
  data: 'data',
} as const;

/** Field IDs of script entries; nested button and export fields map to their controls. */
function scriptFieldId(prefix: string, path: readonly string[]): string | null {
  if (path[0] === 'button') {
    if (path[1] === 'enabled') return `${prefix}-buttons-enabled`;
    if (path[1] === 'buttons' && /^\d+$/u.test(path[2] ?? '')) {
      return `${prefix}-button-${path[2]}-${path[3] === 'visible' ? 'visible' : 'name'}`;
    }
    return `${prefix}-buttons`;
  }
  if (path[0] === 'export_with') {
    return path[1] === 'button' ? `${prefix}-export-button` : `${prefix}-export-data`;
  }
  return mappedFieldId(prefix, path[0], scriptFieldSuffix);
}

function mappedFieldId(
  prefix: string,
  key: string | undefined,
  mapping: Readonly<Record<string, string>>,
): string | null {
  const suffix = key ? mapping[key] : undefined;
  return suffix ? `${prefix}-${suffix}` : null;
}

type WorldbookDraft = Extract<
  DraftEntryV1,
  { type: 'worldbook' }
>['content']['worldbook'];

function worldbookFieldId(
  prefix: string,
  path: readonly string[],
  content: WorldbookDraft,
): string | null {
  if (path[0] === 'extensions') {
    if (path[1] === 'triggers' && path[2]) {
      const index = Number(path[2]);
      const trigger = Number.isSafeInteger(index) ? content.extensions.triggers[index] : path[2];
      return trigger ? `${prefix}-trigger-${trigger}` : null;
    }
    return mappedFieldId(prefix, path[1], worldbookExtensionFieldSuffix);
  }
  return mappedFieldId(prefix, path[0], worldbookFieldSuffix);
}

export function basicFieldIdForPointer(pointer: string | null): string | null {
  const field = pointer ? decodePointer(pointer)[0] : undefined;
  if (field === 'version') return 'draft-version';
  if (field === 'displayName') return 'draft-display-name';
  if (field === 'summary') return 'draft-summary';
  if (field === 'tags') return 'draft-tags';
  return null;
}

export function relationRegionIdForPointer(pointer: string | null): string | null {
  const root = pointer ? decodePointer(pointer)[0] : undefined;
  if (root === 'dependencies') return 'relation-list-dependencies';
  if (root === 'conflicts') return 'relation-list-conflicts';
  return null;
}

export function entryRegionIdForPointer(pointer: string | null): string | null {
  const root = pointer ? decodePointer(pointer)[0] : undefined;
  if (root === 'entries') return 'entry-browser';
  if (root === 'ordering') return 'entry-order-list';
  return null;
}

export function assetRegionIdForPointer(pointer: string | null): string | null {
  const [root, collection] = pointer ? decodePointer(pointer) : [];
  if (root === 'assets') return 'asset-library-title';
  if (root === 'ordering' && collection === 'styleOrder') return 'style-order-list';
  return null;
}

export function entryFieldIdForPointer(
  entry: DraftEntryV3,
  idPrefix: string,
  pointer: string | null,
): string | null {
  if (!pointer) return null;
  const path = decodePointer(pointer);
  const contentPath = path[0] === 'content' ? path.slice(1) : path;
  if (entry.type === 'script') return scriptFieldId(`${idPrefix}-script`, contentPath);
  if (entry.type === 'regex') {
    if (contentPath[0] === 'placement' && contentPath[1]) {
      const index = Number(contentPath[1]);
      const placement = Number.isSafeInteger(index) ? entry.content.placement[index] : null;
      return placement ? `${idPrefix}-placement-${placement}` : null;
    }
    return mappedFieldId(idPrefix, contentPath[0], regexFieldSuffix);
  }
  if (contentPath[0] === 'displayName') return `${idPrefix}-display-name`;
  if (contentPath[0] === 'images' && /^\d+$/u.test(contentPath[1] ?? '')) {
    const field = contentPath[2] ?? 'assetId';
    return `${idPrefix}-image-${contentPath[1]}-${field}`;
  }
  if (contentPath[0] === 'worldbook') {
    return worldbookFieldId(
      `${idPrefix}-worldbook`,
      contentPath.slice(1),
      entry.content.worldbook,
    );
  }
  return null;
}

export function textOffsetAtPosition(text: string, position: EditorTextPosition): number {
  const lines = text.split('\n');
  const lineIndex = Math.min(position.line - 1, Math.max(lines.length - 1, 0));
  let offset = 0;
  for (let index = 0; index < lineIndex; index += 1) {
    offset += (lines[index]?.length ?? 0) + 1;
  }
  const line = lines[lineIndex] ?? '';
  return offset + Math.min(position.column - 1, line.length);
}

export function focusEditorElement(elementId: string | null): void {
  if (!elementId) return;
  const target = document.getElementById(elementId);
  if (!(target instanceof HTMLElement)) return;
  for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function focusTextPosition(
  textarea: HTMLTextAreaElement | null,
  position: EditorTextPosition | null,
): void {
  if (!textarea || !position) return;
  const offset = textOffsetAtPosition(textarea.value, position);
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(offset, offset);
  textarea.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
