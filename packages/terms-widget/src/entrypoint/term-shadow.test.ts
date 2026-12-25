import { afterEach, beforeAll, expect, it, vi } from 'vitest';

/** The part of a constructed stylesheet a term uses; jsdom has none. */
class FakeStyleSheet {
  text = '';
  replaceSync(text: string): void {
    this.text = text;
  }
}

function term(text: string): HTMLElement {
  const element = document.createElement('dao-term');
  element.textContent = text;
  document.body.append(element);
  return element;
}

beforeAll(async () => {
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
  vi.stubGlobal('CSSStyleSheet', FakeStyleSheet);
  await import('./runtime');
});

afterEach(() => { document.body.replaceChildren(); });

it('shares one stylesheet between terms', () => {
  const sheets = [term('林雪'), term('雪女')].map(({ shadowRoot }) => {
    expect(shadowRoot!.querySelector('style')).toBeNull();
    return shadowRoot!.adoptedStyleSheets as unknown as FakeStyleSheet[];
  });
  expect(sheets[0]).toHaveLength(1);
  expect(sheets[0]![0]!.text).toContain('button:focus-visible');
  expect(sheets[1]![0]).toBe(sheets[0]![0]);
});

it('keeps a term\'s button when the term is inserted again', () => {
  const element = term('林雪');
  const button = element.shadowRoot!.querySelector('button');
  document.body.append(document.createElement('p'), element);
  expect(element.shadowRoot!.querySelectorAll('button')).toHaveLength(1);
  expect(element.shadowRoot!.querySelector('button')).toBe(button);
});
