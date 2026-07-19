import type { z } from 'zod';

import type { DraftEntryV1 } from '@/modules/content/domain';
import {
  characterEntrySchemaV1,
  regexEntrySchemaV1,
  worldbookEntrySchemaV1,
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
  if (field === 'displayName') return '角色显示名称不能为空，首尾不能包含空格。';
  if (field === 'comment') return '条目名称需要使用有效文本。';
  if (field === 'maxDepth') return '最大深度必须大于最小深度，并处于有效范围。';
  if (issue.code === 'invalid_type') return '请输入此字段要求的有效值。';
  if (issue.code === 'too_small' || issue.code === 'too_big') return '输入值超出此字段的有效范围。';
  return '当前输入不符合此字段的发布格式。';
}

export function localEntryIssues(entry: DraftEntryV1): readonly LocalEntryIssue[] {
  const result = entry.type === 'worldbook'
    ? worldbookEntrySchemaV1.safeParse(entry.content)
    : entry.type === 'regex'
      ? regexEntrySchemaV1.safeParse(entry.content)
      : characterEntrySchemaV1.safeParse(entry.content);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    pointer: jsonPointerFromPath([
      'content',
      ...issue.path.map((segment) => typeof segment === 'symbol' ? String(segment) : segment),
    ]),
    message: humanEntryIssue(issue),
  }));
}
