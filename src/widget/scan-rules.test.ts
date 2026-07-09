import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
  validateScanRules,
  type ScanRules,
} from './scan-rules';

function defaultSkipRules(): ScanRules['skip'] {
  return DEFAULT_AUTO_INSTALL_SCAN_RULES.skip;
}

describe('scan rules', () => {
  it('includes Tavern message bodies and npc names in the default auto-install roots', () => {
    expect(DEFAULT_AUTO_INSTALL_SCAN_RULES.roots).toEqual([
      {
        match: { type: 'selector', value: '#chat > .mes .mes_text' },
        eligibility: 'tavern-assistant-message',
      },
      {
        match: { type: 'selector', value: 'span.npc-name' },
        eligibility: 'any',
      },
    ]);
  });

  it('compiles selector and tag-prefix rules into reusable helpers', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" is_user="false" is_system="false">
          <div class="mes_text">林雪</div>
        </div>
      </main>
      <span class="npc-name">林雪</span>
      <div data-daoyuan-term-ignore><span id="ignored-child">林雪</span></div>
      <dao-term id="existing-term">林雪</dao-term>
    `;

    const compiled = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const rootMatches = compiled.queryRoots(document.body).map(({ element }) => {
      if (element.classList.contains('mes_text')) {
        return '.mes_text';
      }
      if (element.classList.contains('npc-name')) {
        return 'span.npc-name';
      }
      return element.tagName.toLowerCase();
    });

    expect(rootMatches).toEqual(expect.arrayContaining(['.mes_text', 'span.npc-name']));
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#existing-term')!, document.body)).toBe(true);
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#ignored-child')!, document.body)).toBe(true);
  });

  it('rejects invalid selector rules before install-time scanning starts', () => {
    const invalidRules: ScanRules = {
      roots: [
        {
          match: { type: 'selector', value: '[' },
          eligibility: 'any',
        },
      ],
      skip: defaultSkipRules(),
    };

    expect(() => validateScanRules(invalidRules)).toThrow('Invalid scan rule selector');
  });
});
