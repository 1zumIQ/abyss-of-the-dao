// @vitest-environment node
import { JSDOM } from 'jsdom';
import { within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCharacterCreatorBootstrapScript, createCharacterCreatorStartupScript } from './startup';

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
    runScripts: 'dangerously', beforeParse,
  });
  return within(dom.window.document.body).getByRole('region', { name: 'Reshape Your Fate' });
}

describe('character creator startup', () => {
  it.each(['Vue', 'Zod'])('shows an actionable message before loading when host %s is absent', (missing) => {
    const region = start("document.getElementById('daoyuan-character-creator').textContent='Creator ready';", missing === 'Vue' ? () => {} : provideVue);
    expect(region.textContent).toContain(missing);
    expect(region.textContent).toContain('Update Tavern Helper');
  });

  it('reports an implementation loading failure without claiming that an opening was submitted', () => {
    const region = start('throw new Error("load failed");');
    expect(region.textContent).toContain('No opening was submitted');
  });

  it.each([
    { name: 'ZodError', message: 'private validation detail', visible: 'Tavern Helper provided an incomplete API' },
    { name: 'Error', message: 'The selected chat is unavailable.', visible: 'The selected chat is unavailable.' },
  ])('presents an initial $name bootstrap failure', async ({ name, message, visible }) => {
    const region = start(createCharacterCreatorBootstrapScript('ConfiguredCreator'), (window) => {
      provideDependencies(window);
      Object.defineProperty(window, 'ConfiguredCreator', { value: {
        bootstrapCharacterCreator: () => {
          const error = new window.Error(message);
          error.name = name;
          return Promise.reject(error);
        },
      } });
    });
    await vi.waitFor(() => expect(region.textContent).toContain(visible));
  });
});
