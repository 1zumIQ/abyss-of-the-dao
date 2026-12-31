import { describe, expect, it } from 'vitest';
import { markdownPathOfPage } from './markdown-pages';

const uuid = '0198c0de-0000-7000-8000-000000000001';

describe('Markdown documents of pages', () => {
  it.each([
    ['/', '/llms.txt'],
    ['/zh', '/llms.txt'],
    ['/v52', '/md/v52'],
    ['/zh/v52/lore', '/md/v52/lore'],
    ['/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', '/md/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB'],
    ['/v52/fortunes', '/md/v52/fortunes'],
    ['/zh/v52/characters/Lin', '/md/v52/characters/Lin'],
    ['/v52/lore/a/1-b%2Fc', '/md/v52/lore/a/1-b%2Fc'],
    ['/vws', '/md/vws'],
    ['/zh/vws/characters', '/md/vws/characters'],
    [`/vws/lore/${uuid}`, `/md/vws/lore/${uuid}`],
  ])('names one document of %s for every language', (page, document) => {
    expect(markdownPathOfPage(page)).toBe(document);
  });

  it.each([
    '/changelog',
    '/latest',
    '/latest/characters/Lin',
    '/v52/gallery',
    '/v52/characters',
    '/v52/characters/a/b',
    '/vws/packages',
    `/vws/lore/${uuid}/extra`,
    `/workshop/characters/${uuid}`,
    '/md/v52/characters/Lin',
    '/embed/v52/characters/Lin',
    `/modal/vws/lore/${uuid}`,
    '/api/v1/catalog/agent/search',
  ])('names none for %s', (page) => {
    expect(markdownPathOfPage(page)).toBeNull();
  });
});
