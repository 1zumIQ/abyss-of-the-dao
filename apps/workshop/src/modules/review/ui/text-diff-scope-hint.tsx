'use client';

import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

/** 文本差异只汇总行数与内容大小；正文内容请到本次提交内容中核对。 */
export function TextDiffScopeHint({ label }: Readonly<{ label: string }>) {
  return (
    <WorkshopHelpHint label={label} size="compact">
      <p>差异只统计行数与内容大小的变化；Markdown 与 CSS 正文请在本次提交内容中核对。</p>
    </WorkshopHelpHint>
  );
}
