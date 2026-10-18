'use client';

import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import type { ReactNode } from 'react';

export interface HelpHintProps {
  children: ReactNode;
  /** 字段名,用于拼接触发按钮的无障碍名称(「查看{label}说明」)。 */
  label: string;
}

/**
 * "?" 帮助按钮 + popover:把字段说明文案从常驻布局中收起,
 * 点击后以浮层展示,减少设置区域的纵向占用。
 */
export function HelpHint({ children, label }: HelpHintProps) {
  return (
    <Popover>
      <PopoverTrigger type="button" className="c-entries-help-hint" aria-label={`查看${label}说明`}>
        ?
      </PopoverTrigger>
      <PopoverContent className="c-entries-help-hint__content">
        {children}
      </PopoverContent>
    </Popover>
  );
}
