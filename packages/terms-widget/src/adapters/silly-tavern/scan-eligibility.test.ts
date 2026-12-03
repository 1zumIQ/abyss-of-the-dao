import { connectTavernHelper, type TavernHelperGlobals } from '@daoyuan/tavern-runtime/host-operations';
import { describe, expect, it, vi } from 'vitest';
import {
  getMetadataMessageEligibility,
  isDomEligibleTavernMessage,
  isEligibleScanRoot,
} from './scan-eligibility';

describe('scan eligibility', () => {
  it('allows roots with any eligibility without Tavern filtering', () => {
    document.body.innerHTML = '<div id="root">林雪</div>';
    const root = document.querySelector('#root');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(isEligibleScanRoot(root as HTMLElement, 'any')).toBe(true);
  });

  it('prefers Tavern Helper metadata over conflicting DOM flags', () => {
    document.body.innerHTML = `
      <div class="mes" mesid="2" is_user="true" is_system="false">
        <div id="root" class="mes_text">林雪是真正 AI 回复</div>
      </div>
    `;
    const root = document.querySelector('#root');
    const tavernBridge: TavernHelperGlobals = {
      getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => (
        options?.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    expect(root).toBeInstanceOf(HTMLElement);
    expect(isEligibleScanRoot(
      root as HTMLElement,
      'tavern-assistant-message',
      (row) => getMetadataMessageEligibility(row, connectTavernHelper(tavernBridge)),
    )).toBe(true);
  });

  it('falls back from strict to broad bridge lookups before giving up', () => {
    document.body.innerHTML = `
      <div class="mes" mesid="5" is_user="false" is_system="false">
        <div id="root" class="mes_text">AI 回复提到林雪</div>
      </div>
    `;
    const message = document.querySelector('.mes');
    const tavernBridge: TavernHelperGlobals = {
      getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => {
        if (options?.role === 'assistant' && options.hide_state === 'unhidden') {
          return [];
        }
        if (options?.role === 'all' && messageId === 5) {
          return [{ message_id: 5, role: 'assistant', is_hidden: false }];
        }
        return [];
      }),
    };

    expect(message).toBeInstanceOf(HTMLElement);
    expect(getMetadataMessageEligibility(message as HTMLElement, connectTavernHelper(tavernBridge))).toBe(true);
    expect(tavernBridge.getChatMessages).toHaveBeenCalledWith(5, { role: 'assistant', hide_state: 'unhidden' });
    expect(tavernBridge.getChatMessages).toHaveBeenCalledWith(5, { role: 'all' });
  });

  it('excludes a stale DOM ID when an older Helper clamps its lookup to the last assistant row', () => {
    const row = document.createElement('div');
    row.setAttribute('mesid', '100');
    const host = connectTavernHelper({
      getChatMessages: () => [{ message_id: 99, role: 'assistant', is_hidden: false }],
    });
    expect(getMetadataMessageEligibility(row, host)).toBe(false);
  });

  it('falls back to DOM visibility and role checks when metadata is missing', () => {
    document.body.innerHTML = `
      <div id="assistant" class="mes" is_user="false" is_system="false">
        <div class="mes_text">林雪出现</div>
      </div>
      <div id="user" class="mes" is_user="true" is_system="false">
        <div class="mes_text">用户提到林雪</div>
      </div>
      <div id="hidden" class="mes displayNone" is_user="false" is_system="false">
        <div class="mes_text">隐藏林雪</div>
      </div>
    `;

    expect(isDomEligibleTavernMessage(document.querySelector('#assistant')!)).toBe(true);
    expect(isDomEligibleTavernMessage(document.querySelector('#user')!)).toBe(false);
    expect(isDomEligibleTavernMessage(document.querySelector('#hidden')!)).toBe(false);
  });
});
