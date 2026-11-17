// @vitest-environment node
import { JSDOM } from 'jsdom';
import { within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCharacterCreatorBootstrapScript, createCharacterCreatorStartupScript } from './startup';
import { startupMessages } from './startup-messages';

let dom: JSDOM;
afterEach(() => dom?.window.close());

function provideVue(window: JSDOM['window']) {
  Object.defineProperty(window, 'Vue', { value: { version: '3.5.42', createApp() {}, shallowRef() {} } });
}

function provideDependencies(window: JSDOM['window']) {
  provideVue(window);
  Object.defineProperty(window, 'z', { value: { object() {}, uuidv4() {} } });
}

function start(load: string, beforeParse = provideDependencies) {
  dom = new JSDOM(`<div id="daoyuan-character-creator" role="region" aria-label="Reshape Your Fate">Loading the opening creator…</div><script>${createCharacterCreatorStartupScript(load)}</script>`, {
    runScripts: 'dangerously', url: 'https://creator.test/', beforeParse,
  });
  return within(dom.window.document.body).getByRole('region', { name: 'Reshape Your Fate' });
}

describe('character creator startup', () => {
  it.each([
    { locale: 'en', missing: 'Vue', code: 'vueMissing' },
    { locale: 'en', missing: 'Zod', code: 'zodMissing' },
    { locale: 'zh', missing: 'Vue', code: 'vueMissing' },
    { locale: 'zh', missing: 'Zod', code: 'zodMissing' },
  ] as const)('shows the $locale message when host $missing is absent', ({ locale, missing, code }) => {
    const region = start("document.getElementById('daoyuan-character-creator').textContent='Creator ready';", (window) => {
      if (missing === 'Zod') provideVue(window);
      window.document.cookie = `daoyuan.locale=${locale}; Path=/`;
    });
    expect(region.textContent).toBe(startupMessages[locale][code]);
  });

  it('loads the creator when host dependencies are available', () => {
    const region = start("document.getElementById('daoyuan-character-creator').textContent='Creator ready';");
    expect(region.textContent).toBe('Creator ready');
  });

  it.each([
    { reason: 'ignores unsupported saved preferences', saved: 'fr', languages: ['fr-CA', 'zh-CN'], language: 'fr-CA', locale: 'zh' },
    { reason: 'prioritizes supported saved preferences', saved: 'en', languages: ['zh-CN'], language: 'zh-CN', locale: 'en' },
    { reason: 'defaults to English for unsupported preferences', saved: 'fr', languages: ['fr-CA'], language: 'fr-CA', locale: 'en' },
  ] as const)('$reason', ({ saved, languages, language, locale }) => {
    const region = start("document.getElementById('daoyuan-character-creator').textContent='Creator ready';", (window) => {
      window.document.cookie = `daoyuan.locale=${saved}; Path=/`;
      Object.defineProperty(window.navigator, 'languages', { value: languages });
      Object.defineProperty(window.navigator, 'language', { value: language });
    });
    expect(region.textContent).toBe(startupMessages[locale].vueMissing);
  });

  it('uses browser preferences when an embed blocks cookie access', () => {
    const region = start('', (window) => {
      Object.defineProperty(window.document, 'cookie', { get() { throw new window.DOMException('Blocked', 'SecurityError'); } });
      Object.defineProperty(window.navigator, 'languages', { value: ['zh-CN'] });
    });
    expect(region.textContent).toBe(startupMessages.zh.vueMissing);
  });

  it('does not expose implementation exception text and does not claim an opening was submitted', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const region = start('throw new Error("private load failed");');
    expect(region.textContent).toBe(startupMessages.en.loadFailure);
    expect(errors).toHaveBeenCalledWith('Character creator startup failed', expect.objectContaining({ message: 'private load failed' }));
  });

  it.each([
    { locale: 'en', name: 'ZodError', code: 'zodFailure' },
    { locale: 'en', name: 'Error', code: 'loadFailure' },
    { locale: 'zh', name: 'ZodError', code: 'zodFailure' },
    { locale: 'zh', name: 'Error', code: 'loadFailure' },
  ] as const)('presents an initial $name bootstrap failure in $locale', async ({ locale, name, code }) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = 'private validation detail';
    const region = start(createCharacterCreatorBootstrapScript('ConfiguredCreator'), (window) => {
      provideDependencies(window);
      window.document.cookie = `daoyuan.locale=${locale}; Path=/`;
      Object.defineProperty(window, 'ConfiguredCreator', { value: {
        bootstrapCharacterCreator: () => {
          const error = new window.Error(message);
          error.name = name;
          return Promise.reject(error);
        },
      } });
    });
    await vi.waitFor(() => expect(region.textContent).toBe(startupMessages[locale][code]));
    expect(errors).toHaveBeenCalledWith('Character creator bootstrap failed', expect.objectContaining({ name, message }));
  });

  it('does not leak cross-realm unexpected bootstrap errors', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const region = start(createCharacterCreatorBootstrapScript('ConfiguredCreator'), (window) => {
      provideDependencies(window);
      Object.defineProperty(window, 'ConfiguredCreator', { value: {
        bootstrapCharacterCreator: () => Promise.reject({ name: 'Error', message: 'private cross-realm detail' }),
      } });
    });
    await vi.waitFor(() => expect(region.textContent).toBe(startupMessages.en.loadFailure));
    expect(errors).toHaveBeenCalledWith('Character creator bootstrap failed', expect.objectContaining({ message: 'private cross-realm detail' }));
  });
});
