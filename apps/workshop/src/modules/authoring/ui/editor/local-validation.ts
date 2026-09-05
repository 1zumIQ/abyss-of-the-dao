import type { z } from 'zod';
import {
  inspectWorkshopDymodTavernInstallability,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';

import type { DraftEntryV1 } from '@/modules/content/domain';
import {
  characterNameIssue,
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
} from '@/modules/content/domain';
import { jsonPointerFromPath } from '@/modules/validation/domain';

export type LocalEntryIssue = Readonly<{
  pointer: string;
  message: string;
}>;

function humanEntryIssue(issue: z.core.$ZodIssue): string {
  const field = String(issue.path.at(-1) ?? 'field');
  if (field === 'scriptName') return '脚本名称不能为空，首尾不能包含空格。';
  if (field === 'findRegex') return '匹配表达式不能为空。';
  if (field === 'displayName') return '实体名称不能为空，首尾不能包含空格。';
  if (
    field === 'comment'
    && issue.path.some((segment, index) => (
      segment === 'images' && typeof issue.path[index + 1] === 'number'
    ))
  ) {
    return '图片说明需要使用有效文本，首尾不能包含空格。';
  }
  if (field === 'comment') return '条目名称需要使用有效文本。';
  if (field === 'maxDepth') return '最大深度必须大于最小深度，并处于有效范围。';
  if (issue.code === 'invalid_type') return '请输入此字段要求的有效值。';
  if (issue.code === 'too_small' || issue.code === 'too_big') return '输入值超出此字段的有效范围。';
  return '当前输入不符合此字段的发布格式。';
}

function draftValueAtPath(value: unknown, path: readonly PropertyKey[]): unknown {
  let current = value;
  for (const segment of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<PropertyKey, unknown>)[segment];
  }
  return current;
}

/**
 * 草稿 schema 允许数字字段暂存字符串(输入中的本地态),而这里用的是严格的
 * 发布 schema:对这类字段报「有效值」属于误报。过滤「路径上的草稿值是字符串」
 * 的类型类问题;真正的格式/范围问题仍由完整校验在提交前兜底。
 */
function isDraftTransientTypeIssue(entry: DraftEntryV1, issue: z.core.$ZodIssue): boolean {
  if (issue.code !== 'invalid_type' && issue.code !== 'invalid_union') return false;
  return typeof draftValueAtPath(entry.content, issue.path) === 'string';
}

export function localEntryIssues(entry: DraftEntryV1): readonly LocalEntryIssue[] {
  const nameIssue = entry.type === 'character'
    ? characterNameIssue(entry.content.displayName)
    : null;
  const nameIssues: readonly LocalEntryIssue[] = nameIssue === null ? [] : [{
    pointer: '/content/displayName',
    message: nameIssue,
  }];
  const result = entry.type === 'regex'
    ? regexEntrySchemaV1.safeParse(entry.content)
    : worldbookEntitySchemaV1.safeParse(entry.content);
  if (result.success) {
    let findings: ReturnType<typeof inspectWorkshopDymodTavernInstallability>;
    let pathPrefix: readonly string[];
    if ('worldbook' in result.data) {
      findings = inspectWorkshopDymodTavernInstallability({
        kind: entry.type === 'character' ? 'character' : 'worldbook',
        content: result.data.worldbook,
      });
      pathPrefix = ['content', 'worldbook'];
    } else {
      findings = inspectWorkshopDymodTavernInstallability({
        kind: 'regex',
        content: result.data,
      });
      pathPrefix = ['content'];
    }
    return [...nameIssues, ...findings.map((finding) => ({
      pointer: jsonPointerFromPath([...pathPrefix, ...finding.path]),
      message: finding.message,
    }))];
  }
  const seen = new Set<string>();
  return [...nameIssues, ...result.error.issues
    .filter((issue) => !isDraftTransientTypeIssue(entry, issue))
    .flatMap((issue) => {
      const normalized = {
        pointer: jsonPointerFromPath([
          'content',
          ...issue.path.map((segment) => typeof segment === 'symbol' ? String(segment) : segment),
        ]),
        message: humanEntryIssue(issue),
      };
      const identity = JSON.stringify([normalized.pointer, normalized.message]);
      if (seen.has(identity)) return [];
      seen.add(identity);
      return [normalized];
    })];
}
