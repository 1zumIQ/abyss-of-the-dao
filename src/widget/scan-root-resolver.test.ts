import { describe, expect, it, jest } from '@jest/globals';
import {
  collectAffectedScanRootsForMutations,
  collectScanRoots,
  findScanRootForElement,
  findTavernMessageBodyById,
} from './scan-root-resolver';
import { DEFAULT_AUTO_INSTALL_SCAN_RULES, compileScanRules } from './scan-rules';
import type { TavernBridge } from './scan-eligibility';

const scanRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

describe('scan root resolver', () => {
  it('collects eligible Tavern roots and npc names from compiled scan rules', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户提到林雪</div>
        </div>
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text">林雪出现</div>
        </div>
      </main>
      <span id="npc-root" class="npc-name">林雪</span>
    `;

    const roots = collectScanRoots(document.body, scanRules);

    expect(roots.map((element) => element.id)).toEqual(['assistant-root', 'npc-root']);
  });

  it('maps mutations back to existing and descendant scan roots while skipping widget-owned nodes', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text"><span id="target">没有术语</span></div>
        </div>
      </main>
      <section id="appended-wrapper"></section>
    `;

    const assistantRoot = document.querySelector('#assistant-root')!;
    assistantRoot.setAttribute('data-daoyuan-term-processed', 'true');

    const appendedWrapper = document.querySelector('#appended-wrapper')!;
    appendedWrapper.innerHTML = '<span id="npc-root" class="npc-name" data-daoyuan-term-processed="true">林雪</span>';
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
        target: appendedWrapper,
        addedNodes: [appendedWrapper, widgetPopover],
        removedNodes: [],
      },
    ] as unknown as MutationRecord[];

    const roots = collectAffectedScanRootsForMutations(document.body, scanRules, mutationRecords);

    expect(Array.from(roots).map((element) => element.id).sort()).toEqual(['assistant-root', 'npc-root']);
    expect(assistantRoot.hasAttribute('data-daoyuan-term-processed')).toBe(false);
    expect(document.querySelector('#npc-root')?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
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
    expect(findScanRootForElement(document.body, scanRules, target as HTMLElement)?.id).toBe('assistant-root');
  });

  it('prefers Tavern bridge message lookup before DOM id fallback', () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-2" class="mes" mesid="2" is_user="false" is_system="false">
          <div id="assistant-root" class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const tavernBridge: TavernBridge = {
      retrieveDisplayedMessage: jest.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
    };

    expect(findTavernMessageBodyById(document.body, scanRules, 2, tavernBridge)?.id).toBe('assistant-root');
    expect(findTavernMessageBodyById(document.body, scanRules, 999, tavernBridge)).toBeUndefined();
  });
});
