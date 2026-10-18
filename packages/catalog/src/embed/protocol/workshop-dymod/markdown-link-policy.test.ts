import { describe, expect, it } from 'vitest';

import { isSafeWorkshopMarkdownExternalLink } from './markdown-link-policy';

describe('Workshop Markdown external-link policy', () => {
  it.each([
    'http://example.test/docs',
    'http:example.test/docs',
    'HTTPS://example.test/docs?q=safe#install',
    'mailto:maintainer@example.test',
  ])('allows the existing external link protocol set: %s', (destination) => {
    expect(isSafeWorkshopMarkdownExternalLink(destination)).toBe(true);
  });

  it.each([
    './assets/guide.md',
    '//example.test/docs',
    ' https://example.test/docs',
    'javascript:alert(1)',
    'data:text/html,unsafe',
    'not a URL',
  ])('rejects destinations outside the external link protocol set: %s', (destination) => {
    expect(isSafeWorkshopMarkdownExternalLink(destination)).toBe(false);
  });
});
