import { describe, expect, it } from 'vitest';
import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';

describe('agent Markdown negotiation', () => {
  it.each([
    ['text/markdown', true],
    ['text/html, TEXT/MARKDOWN; q=0.5', true],
    ['text/markdown;q=0, text/html', false],
    ['text/markdown; q=0.000, text/html', false],
    ['text/html', false],
    ['*/*', false],
  ])('negotiates the Markdown media type from %s', (accept, expected) => {
    expect(acceptsAgentMarkdown(accept)).toBe(expected);
  });
});
