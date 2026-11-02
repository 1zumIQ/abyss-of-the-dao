import { connectTavernHelper, type TavernHelperGlobals } from '@daoyuan/tavern-runtime/host-operations';
import { describe, expect, it, vi } from 'vitest';
import { createScanRootResolver } from './scan-root-resolver';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
} from '../../highlighting/scan-rules';

const scanRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

describe('scan root resolver', () => {
  it('collects eligible Tavern roots from compiled scan rules', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户提到林雪</div>
        </div>
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text">林雪出现</div>
        </div>
      </main>
    `;

    const roots = createScanRootResolver({ root: document.body, scanRules }).all();

    expect(roots.map((element) => element.id)).toEqual(['assistant-root']);
  });

  it('maps mutations back to existing and descendant scan roots while skipping widget-owned nodes', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text"><span id="target">没有术语</span></div>
        </div>
      </main>
    `;

    const chat = document.querySelector('#chat')!;
    const appendedMessage = document.createElement('div');
    appendedMessage.className = 'mes';
    appendedMessage.setAttribute('mesid', '4');
    appendedMessage.setAttribute('is_user', 'false');
    appendedMessage.setAttribute('is_system', 'false');
    appendedMessage.innerHTML = '<div id="appended-assistant-root" class="mes_text">林雪</div>';
    chat.append(appendedMessage);
    const widgetPopover = document.createElement('dao-term-popover');
    widgetPopover.setAttribute('data-dao-widget-id', 'dao-widget-1');

    const mutationRecords = [
      {
        type: 'childList',
        target: document.querySelector('#target')!,
        addedNodes: [],
        removedNodes: [],
      },
      {
        type: 'childList',
        target: chat,
        addedNodes: [appendedMessage, widgetPopover],
        removedNodes: [],
      },
    ] as unknown as MutationRecord[];

    const roots = createScanRootResolver({ root: document.body, scanRules })
      .affectedBy(mutationRecords);

    expect(Array.from(roots).map((element) => element.id).sort()).toEqual(['appended-assistant-root', 'assistant-root']);
  });

  it('finds the closest eligible scan root for a changed descendant element', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text"><span id="target">林雪</span></div>
        </div>
      </main>
    `;

    const target = document.querySelector('#target');

    expect(target).toBeInstanceOf(HTMLElement);
    expect(createScanRootResolver({ root: document.body, scanRules })
      .closestTo(target as HTMLElement)?.id).toBe('assistant-root');
  });

  it('prefers Tavern bridge message lookup before DOM id fallback', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-2" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const tavernBridge: TavernHelperGlobals = {
      retrieveDisplayedMessage: vi.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
    };

    const scanRoots = createScanRootResolver({
      root: document.body,
      scanRules,
      tavernHelper: connectTavernHelper(tavernBridge),
    });

    expect(scanRoots.messageBody(2)?.id).toBe('assistant-root');
    expect(scanRoots.messageBody(999)).toBeUndefined();
  });
});
