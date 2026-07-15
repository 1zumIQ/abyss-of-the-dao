import { describe, expect, it } from '@jest/globals';
import {
  hasTavernChatSurface,
  shouldAutoInstallOnSurface,
} from './auto-install-surface';

describe('auto-install surface gate', () => {
  it('detects #chat on the root element itself', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const chat = document.querySelector('#chat')!;
    expect(hasTavernChatSurface(chat)).toBe(true);
  });

  it('detects #chat as a descendant of the root', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    expect(hasTavernChatSurface(document.body)).toBe(true);
    expect(hasTavernChatSurface(document)).toBe(true);
  });

  it('detects ancestor #chat when root is a chat subtree', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes"><div id="leaf" class="mes_text">x</div></div>
      </main>
    `;
    expect(hasTavernChatSurface(document.querySelector('#leaf')!)).toBe(true);
  });

  it('returns false when no chat surface exists', () => {
    document.body.innerHTML = '<main id="other"></main>';
    expect(hasTavernChatSurface(document.body)).toBe(false);
  });

  it('installs on empty chat surface with zero eligible roots', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    expect(shouldAutoInstallOnSurface(document.body, { hasExplicitScanRules: false })).toBe(true);
  });

  it('installs on user-only chat surface with zero eligible assistant roots', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户消息</div>
        </div>
      </main>
    `;
    expect(shouldAutoInstallOnSurface(document.body, { hasExplicitScanRules: false })).toBe(true);
  });

  it('skips default auto-install when the Tavern surface is absent', () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪</div></main>';
    expect(shouldAutoInstallOnSurface(document.body, { hasExplicitScanRules: false })).toBe(false);
  });

  it('installs with explicit scanRules even without #chat', () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪</div></main>';
    expect(shouldAutoInstallOnSurface(document.body, { hasExplicitScanRules: true })).toBe(true);
  });
});
