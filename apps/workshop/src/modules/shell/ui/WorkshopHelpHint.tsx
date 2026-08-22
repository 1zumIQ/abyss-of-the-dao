'use client';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@daoyuan/ui/popover';
import type { ReactNode } from 'react';

import styles from './workshop-help-hint.module.css';

export interface WorkshopHelpHintProps {
  children: ReactNode;
  /** 用于触发按钮的无障碍名称：「查看{label}说明」。 */
  label: string;
  /** 在紧凑标题或浮层控件中缩小触发按钮。 */
  size?: 'default' | 'compact';
}

/** 将稳定的辅助说明收进支持触摸与键盘的按需浮层。 */
export function WorkshopHelpHint({
  children,
  label,
  size = 'default',
}: WorkshopHelpHintProps) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`查看${label}说明`}
        className={styles.trigger}
        data-size={size}
        type="button"
      >
        <span aria-hidden="true">?</span>
      </PopoverTrigger>
      <PopoverContent
        aria-label={`${label}说明`}
        className={styles.content}
        sideOffset={8}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
