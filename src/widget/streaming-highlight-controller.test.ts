import { describe, expect, it, beforeEach, jest } from '@jest/globals';
import { createMessageBindingResolver } from './message-binding-resolver';
import { createStreamingHighlightController } from './streaming-highlight-controller';
import { createTavernEventBridge, type StreamEventBridge } from './tavern-event-bridge';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';
import type { TavernBridge } from './scan-eligibility';

const termIndex: TermIndex = {
  schemaVersion: 2,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '境界', '境界体系'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
      priority: 10,
    },
  ],
};

const scanRules = compileScanRules({
  roots: [{
    match: { type: 'selector', value: '.mes_text' },
    eligibility: 'any',
  }],
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

function createBridgeWithListeners(): {
  bridge: TavernBridge;
  listeners: Map<string, (...args: unknown[]) => void>;
} {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const bridge: TavernBridge = {
    tavern_events: {
      STREAM_TOKEN_RECEIVED: 'stream_token_received',
      GENERATION_ENDED: 'generation_ended',
      GENERATION_STOPPED: 'generation_stopped',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      MESSAGE_UPDATED: 'message_updated',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MORE_MESSAGES_LOADED: 'more_messages_loaded',
    },
    eventOn: jest.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop: jest.fn() };
    }),
    retrieveDisplayedMessage: jest.fn((messageId: number) => ({
      length: 1,
      get: () => document.querySelector(`#message-${messageId} .mes_text`),
    })),
  };
  return { bridge, listeners };
}

describe('streaming highlight controller + tavern adapter', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1">
          <div class="mes_text">开始</div>
        </div>
      </main>
    `;
    delete (globalThis as { SillyTavern?: unknown }).SillyTavern;
  });

  it('prefers SillyTavern streamingProcessor.messageId for stream bookkeeping', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };

    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });

    const controller = createStreamingHighlightController({
      widgetId: 'w-stream',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    // Token event must not patch DOM synchronously.
    listeners.get('stream_token_received')?.();
    expect(document.querySelector('dao-term')).toBeNull();

    document.querySelector('#message-1 .mes_text')!.textContent = '林雪出现';
    // Simulate host DOM commit after the token event.
    controller.handleMutations([{
      type: 'childList',
      target: document.querySelector('#message-1 .mes_text')!,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    // Final flush commits remaining unstable matches.
    listeners.get('generation_ended')?.(1);
    await flush();

    expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    controller.dispose();
  });

  it('reconciles on MESSAGE_UPDATED / MESSAGE_SWIPED without whole-document scan', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1"><div class="mes_text">没有术语</div></div>
        <div id="message-2" class="mes" mesid="2"><div class="mes_text">没有术语</div></div>
      </main>
    `;
    const { bridge, listeners } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });

    const controller = createStreamingHighlightController({
      widgetId: 'w-stream',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    document.querySelector('#message-2 .mes_text')!.textContent = '林雪来了';
    listeners.get('message_updated')?.(2);
    await flush();

    expect(document.querySelector('#message-1 dao-term')).toBeNull();
    expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪');

    document.querySelector('#message-2 .mes_text')!.textContent = '境界体系';
    listeners.get('message_swiped')?.(2);
    await flush();

    expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('境界体系');
    controller.dispose();
  });

  it('treats GENERATION_STOPPED as best-effort reconcile, not canonical final flush', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-stream',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    listeners.get('stream_token_received')?.();
    document.querySelector('#message-1 .mes_text')!.textContent = '林雪';
    controller.handleMutations([{
      type: 'characterData',
      target: document.querySelector('#message-1 .mes_text')!.firstChild!,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    listeners.get('generation_stopped')?.();
    await flush();

    // Best-effort reconcile should still surface committed matches.
    expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
    controller.dispose();
  });
});

describe('createTavernEventBridge', () => {
  it('is a no-op bridge when host events are unavailable', () => {
    const bridge: StreamEventBridge = createTavernEventBridge(undefined);
    const stop = bridge.onToken(() => {
      throw new Error('should not fire');
    });
    stop();
    bridge.dispose();
  });
});
