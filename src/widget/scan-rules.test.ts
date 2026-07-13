import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
  matchesDefaultAutoInstallSkip,
  usesDefaultAutoInstallSkipPolicy,
  validateScanRules,
  type ScanRules,
} from './scan-rules';

function defaultSkipRules(): ScanRules['skip'] {
  return DEFAULT_AUTO_INSTALL_SCAN_RULES.skip;
}

describe('scan rules', () => {
  it('only includes Tavern message bodies in the default auto-install roots', () => {
    expect(DEFAULT_AUTO_INSTALL_SCAN_RULES.roots).toEqual([
      {
        match: { type: 'selector', value: '#chat > .mes .mes_text' },
        eligibility: 'tavern-assistant-message',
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
      <div data-daoyuan-term-ignore><span id="ignored-child">林雪</span></div>
      <dao-term id="existing-term">林雪</dao-term>
      <daoyuan-applause><span id="applause-visual">点赞</span></daoyuan-applause>
    `;

    const compiled = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const rootMatches = compiled.queryRoots(document.body).map(({ element }) => {
      if (element.classList.contains('mes_text')) {
        return '.mes_text';
      }
      return element.tagName.toLowerCase();
    });

    expect(rootMatches).toEqual(['.mes_text']);
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#existing-term')!, document.body)).toBe(true);
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#ignored-child')!, document.body)).toBe(true);
    expect(compiled.shouldSkipClosestAncestor(document.querySelector('#applause-visual')!, document.body)).toBe(true);
  });

  it('keeps the optimized default skip predicate equivalent to the declared rules', () => {
    document.body.innerHTML = `
      <a></a>
      <span data-daoyuan-term-ignore></span>
      <span aria-hidden="true"></span>
      <span aria-hidden="True"></span>
      <span contenteditable></span>
      <span contenteditable="false"></span>
      <span contenteditable="FALSE"></span>
      <dao-custom></dao-custom>
      <span></span>
    `;
    const compiled = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

    for (const element of document.body.children) {
      const declaredMatch = compiled.skip.some((rule) => rule.matches(element));
      expect(matchesDefaultAutoInstallSkip(element)).toBe(declaredMatch);
    }

    expect(usesDefaultAutoInstallSkipPolicy(compiled.raw.skip)).toBe(true);
    expect(usesDefaultAutoInstallSkipPolicy([...compiled.raw.skip].reverse())).toBe(false);
    const mutatedDefault = DEFAULT_AUTO_INSTALL_SCAN_RULES.skip.map((rule) => ({
      ...rule,
      match: { ...rule.match },
    }));
    mutatedDefault[1].match.value = '[hidden]';
    expect(usesDefaultAutoInstallSkipPolicy(mutatedDefault)).toBe(false);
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
