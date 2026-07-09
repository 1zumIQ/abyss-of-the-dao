import { readFileSync } from 'node:fs';

function fixtureDocument(): Document {
  return new DOMParser().parseFromString(
    readFileSync('public/scripts/fixture.html', 'utf8'),
    'text/html',
  );
}

function anchorHrefs(document: Document): string[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .map((anchor) => anchor.getAttribute('href') ?? '');
}

describe('script fixture', () => {
  it('exposes a reusable host nonce for CSP-sensitive widget automation paths', () => {
    const document = fixtureDocument();

    const nonceScript = document.querySelector<HTMLScriptElement>('script[data-fixture-host-nonce]');
    expect(nonceScript).not.toBeNull();
    expect(nonceScript?.nonce).toBe('fixture-host-csp-nonce');
  });

  it('exposes every static script asset and widget target route as crawlable links', () => {
    const document = fixtureDocument();

    expect(anchorHrefs(document)).toEqual(expect.arrayContaining([
      '/scripts/fixture.html',
      '/scripts/fixture.html?no-auto=1',
      '/scripts/prod/latest/daoyuan-term-widget.js',
      '/scripts/prod/latest/daoyuan-term-widget.min.js',
      '/scripts/prod/latest/daoyuan-term-widget.runtime.js',
      '/scripts/prod/latest/daoyuan-term-widget.runtime.min.js',
      '/scripts/prod/latest/manifest.json',
      '/scripts/prod/latest/term-index/latest.json',
      '/scripts/prod/latest/term-index/v49.json',
      '/scripts/prod/latest/term-index/v50.json',
      '/scripts/prod/latest/term-index/v51.json',
      '/scripts/prod/latest/term-index/v52.json',
      '/scripts/preview/latest/daoyuan-term-widget.js',
      '/scripts/preview/latest/daoyuan-term-widget.min.js',
      '/scripts/preview/latest/daoyuan-term-widget.runtime.js',
      '/scripts/preview/latest/daoyuan-term-widget.runtime.min.js',
      '/scripts/preview/latest/manifest.json',
      '/scripts/preview/latest/term-index/latest.json',
      '/scripts/preview/latest/term-index/v49.json',
      '/scripts/preview/latest/term-index/v50.json',
      '/scripts/preview/latest/term-index/v51.json',
      '/scripts/preview/latest/term-index/v52.json',
      '/v52/characters/%E6%9E%97%E9%9B%AA',
      '/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      '/v52/characters/%E7%8E%8B%E6%9E%97',
      '/embed/v52/characters/%E7%8E%8B%E6%9E%97',
      '/v52/lore/%E5%8A%BF%E5%8A%9B/28-%E5%B9%BF%E5%AF%92%E5%AE%AB',
      '/embed/v52/lore/%E5%8A%BF%E5%8A%9B/28-%E5%B9%BF%E5%AF%92%E5%AE%AB',
      '/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      '/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      '/v52/characters/%E4%B8%8D%E5%AD%98%E5%9C%A8%E7%9A%84%E8%A7%92%E8%89%B2',
      '/embed/v52/characters/%E4%B8%8D%E5%AD%98%E5%9C%A8%E7%9A%84%E8%A7%92%E8%89%B2',
      '/v52/lore/%E5%8A%BF%E5%8A%9B/999-%E4%B8%8D%E5%AD%98%E5%9C%A8',
      '/embed/v52/lore/%E5%8A%BF%E5%8A%9B/999-%E4%B8%8D%E5%AD%98%E5%9C%A8',
      '/not-a-version/characters/%E6%9E%97%E9%9B%AA',
      '/embed/not-a-version/characters/%E6%9E%97%E9%9B%AA',
      '/scripts/__missing-embed.html',
    ]));
  });

  it('exposes manual buttons for successful and failing iframe embed states', () => {
    const document = fixtureDocument();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-fixture-open-embed]'))
      .map((button) => ({
        scenario: button.dataset.fixtureScenario,
        src: button.dataset.fixtureSrc,
        fallbackHref: button.dataset.fixtureFallbackHref,
        forceError: button.dataset.fixtureForceError,
      }));

    expect(buttons).toEqual(expect.arrayContaining([
      expect.objectContaining({
        scenario: 'character-success',
        src: '/embed/v52/characters/%E6%9E%97%E9%9B%AA',
        fallbackHref: '/v52/characters/%E6%9E%97%E9%9B%AA',
      }),
      expect.objectContaining({
        scenario: 'lore-success',
        src: '/embed/v52/lore/%E5%8A%BF%E5%8A%9B/28-%E5%B9%BF%E5%AF%92%E5%AE%AB',
        fallbackHref: '/v52/lore/%E5%8A%BF%E5%8A%9B/28-%E5%B9%BF%E5%AF%92%E5%AE%AB',
      }),
      expect.objectContaining({
        scenario: 'character-404',
        src: '/embed/v52/characters/%E4%B8%8D%E5%AD%98%E5%9C%A8%E7%9A%84%E8%A7%92%E8%89%B2',
        fallbackHref: '/v52/characters/%E4%B8%8D%E5%AD%98%E5%9C%A8%E7%9A%84%E8%A7%92%E8%89%B2',
      }),
      expect.objectContaining({
        scenario: 'lore-404',
        src: '/embed/v52/lore/%E5%8A%BF%E5%8A%9B/999-%E4%B8%8D%E5%AD%98%E5%9C%A8',
        fallbackHref: '/v52/lore/%E5%8A%BF%E5%8A%9B/999-%E4%B8%8D%E5%AD%98%E5%9C%A8',
      }),
      expect.objectContaining({
        scenario: 'invalid-version-404',
        src: '/embed/not-a-version/characters/%E6%9E%97%E9%9B%AA',
        fallbackHref: '/not-a-version/characters/%E6%9E%97%E9%9B%AA',
      }),
      expect.objectContaining({
        scenario: 'forced-iframe-error',
        src: '/scripts/__missing-embed.html',
        fallbackHref: '/scripts/__missing-embed.html',
        forceError: 'true',
      }),
    ]));
  });

  it('exposes a standalone npc-name host target for default auto-install scanning', () => {
    const document = fixtureDocument();
    const npcName = document.querySelector<HTMLElement>('span.npc-name');

    expect(npcName).not.toBeNull();
    expect(npcName?.id).toBe('fixture-npc-name');
    expect(npcName?.textContent).toContain('林雪');
  });
});
