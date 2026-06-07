import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import React from 'react';
import { describe, it } from 'vitest';

describe('react-markdown-list', () => {
  it('renders list items with remark-breaks', () => {
    const text = `唐弎人物设定\n\n*   **境界：** 筑基后期（道基已毁）\n    第二行测试\n\n*   **身份：** 万法宗`;
    const { container } = render(<ReactMarkdown remarkPlugins={[remarkBreaks]}>{text}</ReactMarkdown>);
    console.log(container.innerHTML);
  });
});
