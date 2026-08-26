import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MarkdownSection } from './MarkdownSection';

describe('MarkdownSection rendering', () => {
  it('uses the shared page-safe heading and GFM presentation contract', () => {
    render(
      <MarkdownSection
        value={'# 一级标题\n\n## 二级标题\n\n###### 六级标题\n\n~~旧说明~~\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |\n\n1. 第一步\n2. 第二步\n\n- [ ] 父任务\n  - 子项'}
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: '一级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: '二级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 6, name: '六级标题' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByText('旧说明').tagName).toBe('DEL');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('第一步').closest('ol')).not.toBeNull();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText('子项').closest('ul')).not.toBe(
      screen.getByText('父任务').closest('ul'),
    );
  });
});
