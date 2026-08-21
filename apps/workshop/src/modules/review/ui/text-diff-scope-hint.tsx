'use client';

import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

/** 文本差异只汇总行数与字节数;正文内容请到对应提交内容中核对。 */
export function TextDiffScopeHint({ label }: Readonly<{ label: string }>) {
  return (
    <WorkshopHelpHint label={label}>
      <p>差异只统计行数与 UTF-8 字节数的变化;Markdown 与 CSS 正文请在对应提交内容中核对。</p>
    </WorkshopHelpHint>
  );
}
