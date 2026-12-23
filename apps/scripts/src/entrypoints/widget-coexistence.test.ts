import { afterEach, describe, expect, it, vi } from 'vitest';
import '@daoyuan/terms-widget/widget';
import {
  configureDaoyuanApplauseVersionPolicy,
  DAOYUAN_APPLAUSE_TAG,
  registerDaoyuanApplauseElement,
} from '@daoyuan/applause/widget';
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

afterEach(() => vi.restoreAllMocks());

describe('term and applause widget coexistence', () => {
  it('keeps public globals, custom elements, and scan ownership disjoint', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, {
      headers: { 'x-daoyuan-region-availability': 'available' },
    }));
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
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
    const applause = visual.closest(DAOYUAN_APPLAUSE_TAG)!;
    expect(rules.skip.some((rule) => rule.mode === 'closest-ancestor' && rule.matches(applause))).toBe(true);

    // Activating the slotted visual reaches Applause. jsdom lacks its required top layer.
    visual.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }));
    await vi.waitFor(() => expect(warnings).toHaveBeenCalledWith(
      expect.any(String), expect.objectContaining({ code: 'unsupported-top-layer' }),
    ));
  });
});
