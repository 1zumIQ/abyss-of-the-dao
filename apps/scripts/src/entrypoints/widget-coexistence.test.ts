import { describe, expect, it } from 'vitest';
import '@daoyuan/terms-widget/widget';
import {
  configureDaoyuanApplauseVersionPolicy,
  DAOYUAN_APPLAUSE_TAG,
  registerDaoyuanApplauseElement,
} from '@/modules/catalog/applause/widget';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@daoyuan/content/versioning';
import {
  compileScanRules,
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
} from '@daoyuan/terms-widget/scan-rules';

configureDaoyuanApplauseVersionPolicy({
  defaultVersion: DEFAULT_VERSION_KEY,
  normalizeVersion: normalizeVersionKey,
});
registerDaoyuanApplauseElement();

describe('term and applause widget coexistence', () => {
  it('keeps public globals, custom elements, and scan ownership disjoint', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" is_user="false" is_system="false">
          <div class="mes_text">
            <${DAOYUAN_APPLAUSE_TAG} character-id="2">
              <span id="third-party-applause-visual">
                为林雪点赞
              </span>
            </${DAOYUAN_APPLAUSE_TAG}>
          </div>
        </div>
      </main>
    `;

    const visual = document.querySelector('#third-party-applause-visual')!;
    const rules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

    expect(window.DaoYuanTermWidget).toEqual(expect.objectContaining({
      autoInstall: expect.any(Function),
      install: expect.any(Function),
      uninstall: expect.any(Function),
    }));
    expect(customElements.get('dao-term-widget')).toBeDefined();
    expect(customElements.get(DAOYUAN_APPLAUSE_TAG)).toBeDefined();
    expect(customElements.get('daoyuan-applause-count')).toBeUndefined();
    expect(rules.shouldSkipClosestAncestor(visual, document.body)).toBe(true);
  });
});
