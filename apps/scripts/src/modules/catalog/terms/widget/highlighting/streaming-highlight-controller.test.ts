import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { applyCommittedSpans } from './highlight-dom-applier';
import { createMessageBindingResolver } from '../adapters/silly-tavern/message-binding-resolver';
import { createStreamingHighlightController } from './streaming-highlight-controller';
import {
  createTavernEventBridge,
  type StreamEventBridge,
} from '../adapters/silly-tavern/tavern-event-bridge';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@daoyuan/catalog/terms/index';
import type { TavernBridge } from '../adapters/silly-tavern/scan-eligibility';

const termIndex: TermIndex = {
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
      GENERATION_STARTED: 'generation_started',
      GENERATION_ENDED: 'generation_ended',
      GENERATION_STOPPED: 'generation_stopped',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      MESSAGE_UPDATED: 'message_updated',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MORE_MESSAGES_LOADED: 'more_messages_loaded',
    },
    eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop: vi.fn() };
    }),
    retrieveDisplayedMessage: vi.fn((messageId: number) => ({
      length: 1,
      get: () => document.querySelector(`#message-${messageId} .mes_text`),
    })),
  };
  return { bridge, listeners };
}

/**
 * Bridge whose `tavern-assistant-message` eligibility can be flipped mid-run.
 * Mirrors SillyTavern: getChatMessages reports the message as hidden/unhidden,
 * so the widget stops reconciling the message while it is hidden.
 */
function createEligibilityFlipBridge(): {
  bridge: TavernBridge;
  listeners: Map<string, (...args: unknown[]) => void>;
  hidden: { value: boolean };
} {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const hidden = { value: false };
  const bridge: TavernBridge = {
    tavern_events: {
      STREAM_TOKEN_RECEIVED: 'stream_token_received',
      GENERATION_STARTED: 'generation_started',
      GENERATION_ENDED: 'generation_ended',
      GENERATION_STOPPED: 'generation_stopped',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      MESSAGE_UPDATED: 'message_updated',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MORE_MESSAGES_LOADED: 'more_messages_loaded',
    },
    eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop: vi.fn() };
    }),
    retrieveDisplayedMessage: vi.fn((messageId: number) => ({
      length: 1,
      get: () => document.querySelector(`#message-${messageId} .mes_text`),
    })),
    getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => {
      if (messageId !== 1) {
        return [];
      }
      const element = document.querySelector('#message-1');
      const isUser = element?.getAttribute('is_user') === 'true';
      const isSystem = element?.getAttribute('is_system') === 'true';
      const role = isUser ? 'user' : isSystem ? 'system' : 'assistant';
      if (options?.role === 'assistant' && role !== 'assistant') {
        return [];
      }
      if (options?.hide_state === 'unhidden' && hidden.value) {
        return [];
      }
      return [{ message_id: 1, role, is_hidden: hidden.value }];
    }),
  };
  return { bridge, listeners, hidden };
}

describe('streaming highlight controller + tavern adapter', () => {
  beforeEach(() => {
    vi.stubGlobal('SillyTavern', undefined);
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1">
          <div class="mes_text">开始</div>
        </div>
      </main>
    `;
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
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

  it('treats token events as pre-DOM bookkeeping and waits for a real mutation', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const controller = createStreamingHighlightController({
      widgetId: 'w-token-phase',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding: createMessageBindingResolver({
        root: document.body,
        scanRules,
        tavernBridge: bridge,
      }),
      eventBridge: createTavernEventBridge(bridge),
    });

    listeners.get('stream_token_received')?.('林雪');
    await flush();

    expect(controller.getMessageState(1)).toBeUndefined();
    expect(bridge.retrieveDisplayedMessage).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('reuses the connected message root after the first binding resolution', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const controller = createStreamingHighlightController({
      widgetId: 'w-root-cache',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding: createMessageBindingResolver({
        root: document.body,
        scanRules,
        tavernBridge: bridge,
      }),
      eventBridge: createTavernEventBridge(bridge),
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    controller.processRoots([root], 'streaming');
    (bridge.retrieveDisplayedMessage as Mock).mockClear();

    listeners.get('stream_token_received')?.('开始林雪');
    root.textContent = '开始林雪';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(bridge.retrieveDisplayedMessage).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('uses paint-only spans during streaming and hydrates interactive terms on final flush', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const paint = vi.fn((
      _messageId: number,
      snapshot: { versionToken: string },
      spans: readonly unknown[],
    ) => ({
      status: 'painted' as const,
      versionToken: snapshot.versionToken,
      paintedSpanCount: spans.length,
    }));
    const clear = vi.fn();
    const controller = createStreamingHighlightController({
      widgetId: 'w-paint-stream',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding: createMessageBindingResolver({
        root: document.body,
        scanRules,
        tavernBridge: bridge,
      }),
      eventBridge: createTavernEventBridge(bridge),
      streamPainter: {
        supported: true,
        paint,
        clear,
        dispose: vi.fn(),
      },
    });
    const root = document.querySelector('#message-1 .mes_text')!;

    listeners.get('stream_token_received')?.('林雪说了很久');
    root.textContent = '林雪说了很久';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(paint).toHaveBeenCalled();
    expect(root.querySelector('dao-term')).toBeNull();

    // A token arrives before SillyTavern mutates the message DOM. The current
    // paint must remain visible through that gap and be replaced only after the
    // authoritative post-write mutation is processed.
    paint.mockClear();
    clear.mockClear();
    listeners.get('stream_token_received')?.('林雪说了很久以后');

    expect(clear).not.toHaveBeenCalled();
    expect(paint).not.toHaveBeenCalled();

    root.textContent = '林雪说了很久以后';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(paint).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();

    listeners.get('generation_ended')?.(1);
    await flush();

    expect(clear).toHaveBeenCalledWith(1);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    controller.dispose();
  });

  it('paints a term at the end of a closed semantic run before final flush', async () => {
    const { bridge } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const paint = vi.fn((
      _messageId: number,
      snapshot: { versionToken: string },
      spans: readonly { text: string; runId: string }[],
    ) => ({
      status: 'painted' as const,
      versionToken: snapshot.versionToken,
      paintedSpanCount: spans.length,
    }));
    const controller = createStreamingHighlightController({
      widgetId: 'w-closed-run',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding: createMessageBindingResolver({
        root: document.body,
        scanRules,
        tavernBridge: bridge,
      }),
      eventBridge: createTavernEventBridge(bridge),
      streamPainter: {
        supported: true,
        paint,
        clear: vi.fn(),
        dispose: vi.fn(),
      },
    });
    const root = document.querySelector('#message-1 .mes_text')!;

    root.innerHTML = '<p>旁白林雪</p>';
    controller.processRoots([root], 'streaming');
    expect(paint.mock.calls.at(-1)?.[2]).toEqual([]);

    // Appending a new paragraph closes the previous matchable run. Its trailing
    // term is now stable even though the overall message is still streaming.
    root.innerHTML = '<p>旁白林雪</p><p>后续内容</p>';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(paint.mock.calls.at(-1)?.[2]).toEqual([
      expect.objectContaining({ text: '林雪', runId: 'run-0' }),
    ]);
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);
    controller.dispose();
  });

  it('hydrates before post-response MVU work when SillyTavern emits chat.length at generation end', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const clear = vi.fn();
    const controller = createStreamingHighlightController({
      widgetId: 'w-mvu-boundary',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding: createMessageBindingResolver({
        root: document.body,
        scanRules,
        tavernBridge: bridge,
      }),
      eventBridge: createTavernEventBridge(bridge),
      streamPainter: {
        supported: true,
        paint(messageId, snapshot, spans) {
          return {
            status: 'painted',
            versionToken: snapshot.versionToken,
            paintedSpanCount: spans.length,
          };
        },
        clear,
        dispose: vi.fn(),
      },
    });
    const root = document.querySelector('#message-1 .mes_text')!;

    listeners.get('stream_token_received')?.('林雪说了很久');
    root.textContent = '林雪说了很久';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(root.querySelector('dao-term')).toBeNull();
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    // Current SillyTavern calls GENERATION_ENDED with chat.length (2), while
    // the completed assistant message is zero-based mesid=1. MVU starts from
    // the subsequent awaited MESSAGE_RECEIVED listener, so hydration must
    // already happen at this boundary without waiting for MVU's rerender.
    listeners.get('generation_ended')?.(2);
    await flush();

    expect(clear).toHaveBeenCalledWith(1);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    expect(controller.getMessageState(2)).toBeUndefined();

    controller.dispose();
  });

  it('does not final-flush a missing message id into the latest eligible root', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1"><div class="mes_text">开始</div></div>
        <div id="message-2" class="mes" mesid="2"><div class="mes_text">林雪出现</div></div>
      </main>
    `;
    const { bridge, listeners } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-final-root-safety',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root1 = document.querySelector('#message-1 .mes_text')!;
    controller.processRoots([root1], 'streaming');
    document.querySelector('#message-1')!.remove();

    listeners.get('generation_ended')?.(1);
    await flush();

    expect(document.querySelector('#message-2 dao-term')).toBeNull();
    expect(controller.getMessageState(1)).toBeUndefined();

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

  it('does not unwrap live highlights when snapshot budget is exceeded (Issue 1 / I2)', () => {
    const { bridge } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    // maxSegments=1 allows the first plain-text pass (1 segment), fails later multi-segment DOM.
    const controller = createStreamingHighlightController({
      widgetId: 'w-budget',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      budget: { maxSegmentsPerSnapshot: 1 },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const committed = controller.getMessageState(1)?.committedSpans;
    const tokenBefore = controller.getMessageState(1)?.lastAppliedVersionToken;
    expect(committed?.length).toBeGreaterThan(0);
    expect(tokenBefore).toBeDefined();

    // Re-seed a live term so we can prove non-destruction (host rewrite cleared terms).
    const seed = document.createElement('dao-term');
    seed.setAttribute('data-dao-widget-id', 'w-budget');
    seed.setAttribute('data-term-id', 'character:林雪');
    seed.textContent = '林雪';
    root.replaceChildren(seed);
    root.append(
      Object.assign(document.createElement('span'), { className: 'text_segment', textContent: '出' }),
      Object.assign(document.createElement('span'), { className: 'text_segment', textContent: '现' }),
    );

    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')).toBe(seed);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(controller.getMessageState(1)?.committedSpans).toEqual(committed);
    expect(controller.getMessageState(1)?.lastAppliedVersionToken).toBe(tokenBefore);
    expect(controller.getMessageState(1)?.lastSkipReason).toBe('max-segments-per-snapshot');
    expect(controller.getMessageState(1)?.lastFallbackReason).toBe('max-segments-per-snapshot');

    controller.dispose();
  });

  it('does not create skeleton state when budget exceeds with no prior state (I2)', () => {
    const { bridge } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-budget-empty',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      budget: { maxCharactersPerSnapshot: 1 },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪出现';
    controller.processRoots([root], 'reconcile');
    expect(controller.getMessageState(1)).toBeUndefined();
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('does not create skeleton state when root is skipped (I2)', () => {
    const { bridge } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-skip',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.setAttribute('contenteditable', 'true');
    root.textContent = '林雪';
    controller.processRoots([root], 'reconcile');
    expect(controller.getMessageState(1)).toBeUndefined();
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('cleans existing highlights and drops state when a root becomes skipped', () => {
    const { bridge } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-skip-existing',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(controller.getMessageState(1)?.committedSpans.length).toBeGreaterThan(0);

    root.setAttribute('contenteditable', 'true');
    controller.processRoots([root], 'reconcile');

    expect(root.querySelector('dao-term')).toBeNull();
    expect(controller.getMessageState(1)).toBeUndefined();

    controller.dispose();
  });

  it('on streaming apply failure retries once then terminals clean mid-stream (I6)', () => {
    const { bridge } = createBridgeWithListeners();
    // Short terms so streaming commits a span that apply must wrap (and will fail on budget 0).
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    // Budget 0 forces constructive apply failure on every pass.
    const controller = createStreamingHighlightController({
      widgetId: 'w-fail',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      budget: { maxApplyOperationsPerMessage: 0 },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    // Streaming establishes activeStreamingMessageId so terminal I6 stays true.
    controller.processRoots([root], 'streaming');

    expect(root.querySelector('dao-term')).toBeNull();
    const state = controller.getMessageState(1);
    expect(state?.committedSpans).toEqual([]);
    expect(state?.lastAppliedVersionToken).toBeUndefined();
    expect(state?.streamingActive).toBe(true);
    expect(state?.lastFallbackReason).toBeDefined();

    controller.dispose();
  });

  it('terminal failure after generation end leaves streamingActive false', async () => {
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
      widgetId: 'w-end-fail',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      budget: { maxApplyOperationsPerMessage: 0 },
    });

    listeners.get('stream_token_received')?.();
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    listeners.get('generation_ended')?.(1);
    await flush();

    const state = controller.getMessageState(1);
    expect(root.querySelector('dao-term')).toBeNull();
    expect(state?.committedSpans).toEqual([]);
    expect(state?.streamingActive).toBe(false);
    expect(state?.lastAppliedVersionToken).toBeUndefined();

    controller.dispose();
  });

  it('terminal failure after generation_stopped leaves streamingActive false', async () => {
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
      widgetId: 'w-stop-fail',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      budget: { maxApplyOperationsPerMessage: 0 },
    });

    listeners.get('stream_token_received')?.();
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.handleMutations([{
      type: 'childList',
      target: root,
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

    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('clears empty desired set through apply when needsApply is true', () => {
    const { bridge } = createBridgeWithListeners();
    const matcher = createTermMatcher(termIndex);
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-empty',
      root: document.body,
      scanRules,
      matcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    root.textContent = '没有术语';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')).toBeNull();
    expect(controller.getMessageState(1)?.committedSpans).toEqual([]);

    controller.dispose();
  });

  it('skips DOM reapply on identical snapshot reprocess (Issue 5 no-op)', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let domWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-noop',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      withDomWrite: (write) => {
        domWrites += 1;
        return write();
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    // Reconcile commits + applies; stores versionToken from snapshot-with-terms path after...
    // actually stores pre-apply snapshot token; token is stable bare vs with-terms.
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const termNode = root.querySelector('dao-term');
    const writesAfterFirst = domWrites;
    expect(writesAfterFirst).toBeGreaterThan(0);

    // Identical reprocess as streaming: same token + same spans → needsApply false, no DOM write.
    controller.processRoots([root], 'streaming');
    expect(root.querySelector('dao-term')).toBe(termNode);
    expect(domWrites).toBe(writesAfterFirst);

    controller.dispose();
  });

  it('skips DOM reapply on pure append when live terms still match', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let domWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-pure-append-noop',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      withDomWrite: (write) => {
        domWrites += 1;
        return write();
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了';
    controller.processRoots([root], 'streaming');
    const termNode = root.querySelector('dao-term');
    expect(termNode?.textContent).toBe('林雪');
    const writesAfterFirst = domWrites;
    expect(writesAfterFirst).toBeGreaterThan(0);

    root.append(document.createTextNode('很久'));
    controller.processRoots([root], 'streaming');

    expect(root.querySelector('dao-term')).toBe(termNode);
    expect(root.textContent).toBe('林雪说了很久');
    expect(domWrites).toBe(writesAfterFirst);

    controller.dispose();
  });

  it('skips DOM reapply on identical reconcile when live terms already match', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let domWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-reconcile-noop',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      withDomWrite: (write) => {
        domWrites += 1;
        return write();
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');
    const termNode = root.querySelector('dao-term');
    expect(termNode?.textContent).toBe('林雪');
    const writesAfterFirst = domWrites;
    expect(writesAfterFirst).toBeGreaterThan(0);

    controller.processRoots([root], 'reconcile');

    expect(root.querySelector('dao-term')).toBe(termNode);
    expect(root.textContent).toBe('林雪说了很久');
    expect(domWrites).toBe(writesAfterFirst);

    controller.dispose();
  });

  it('controller-owned recovery re-applies when same-text rewrite drops live terms', async () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let applies = 0;
    let hostWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-structural-recover',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans: (opts) => {
        applies += 1;
        return applyCommittedSpans(opts);
      },
      withDomWrite: (write) => {
        const result = write();
        hostWrites += 1;
        // Same visible text, but destroy dao-term nodes (Tavern-style restamp).
        if (hostWrites === 1) {
          const live = document.querySelector('#message-1 .mes_text')!;
          live.innerHTML = '林雪说了很久';
        }
        return result;
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    await flush();

    expect(hostWrites).toBeGreaterThanOrEqual(1);
    expect(applies).toBeGreaterThanOrEqual(2);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    controller.dispose();
  });

  it('controller-owned withDomWrite recovery re-snapshots when host text diverges during apply', async () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪', '境界'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let applies = 0;
    let hostWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-after-dom-write',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans: (opts) => {
        applies += 1;
        return applyCommittedSpans(opts);
      },
      withDomWrite: (write) => {
        const result = write();
        hostWrites += 1;
        // Concurrent host rewrite while the stream observer would be paused.
        // Trailing stable text keeps 林雪 committed during the first stream apply.
        if (hostWrites === 1) {
          document.querySelector('#message-1 .mes_text')!.textContent = '林雪与境界相关说了很久';
        }
        return result;
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    // Enough trailing text so streaming mode commits 林雪 (not only pendingTail).
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    await flush();

    // Recovery must drive at least one more apply for the rewritten stream text.
    expect(hostWrites).toBeGreaterThanOrEqual(1);
    expect(applies).toBeGreaterThanOrEqual(2);
    expect(root.textContent).toContain('境界');
    const terms = Array.from(root.querySelectorAll('dao-term')).map((el) => el.textContent);
    expect(terms).toEqual(expect.arrayContaining(['林雪', '境界']));

    controller.dispose();
  });

  it('idle reconcile does not stream-recover concurrent host rewrite during apply', async () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪', '境界'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let applies = 0;
    let hostWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-idle-no-recover',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans: (opts) => {
        applies += 1;
        return applyCommittedSpans(opts);
      },
      withDomWrite: (write) => {
        const result = write();
        hostWrites += 1;
        if (hostWrites === 1) {
          document.querySelector('#message-1 .mes_text')!.textContent = '林雪与境界相关说了很久';
        }
        return result;
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');
    await flush();

    // Without an active stream, text divergence must not schedule recovery applies.
    expect(applies).toBe(1);
    expect(root.textContent).toBe('林雪与境界相关说了很久');
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('reapplies identical committed spans after a same-text host rewrite drops live terms', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let domWrites = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-same-text-rewrite',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      withDomWrite: (write) => {
        domWrites += 1;
        return write();
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const writesAfterFirst = domWrites;

    root.innerHTML = '林雪说了很久';
    controller.processRoots([root], 'streaming');

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪说了很久');
    expect(domWrites).toBeGreaterThan(writesAfterFirst);

    controller.dispose();
  });

  it('reapplies after Tavern-style pure-append innerHTML rewrite (Issue 5 host-safe)', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    // Short terms so first stream tick can commit mid-stream.
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-rewrite',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    listeners.get('stream_token_received')?.();
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const spansBefore = controller.getMessageState(1)?.committedSpans ?? [];
    expect(spansBefore).toEqual([
      expect.objectContaining({ text: '林雪', start: 0, end: 2 }),
    ]);

    // Host pure-append rewrite destroys dao-term nodes (Tavern innerHTML model).
    root.innerHTML = '林雪说话了很久';
    listeners.get('stream_token_received')?.();
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪说话了很久');
    const spansAfter = controller.getMessageState(1)?.committedSpans ?? [];
    expect(spansAfter).toEqual(spansBefore.map((span) => expect.objectContaining({
      text: span.text,
      start: span.start,
      end: span.end,
      recordId: span.recordId,
    })));

    controller.dispose();
  });

  it('commits cross-token term after incomplete stream with fade wrappers', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪', '广寒宫圣女'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-fade',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    listeners.get('stream_token_received')?.();
    root.innerHTML = '<span class="text_segment">广</span><span class="text_segment">寒</span>';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();
    expect(root.querySelector('dao-term')).toBeNull();

    const filler = '。'.repeat(5);
    root.innerHTML = [
      '<span class="text_segment">广</span>',
      '<span class="text_segment">寒</span>',
      '<span class="text_segment">宫</span>',
      '<span class="text_segment">圣</span>',
      '<span class="text_segment">女</span>',
      `<span class="text_segment">${filler}</span>`,
    ].join('');
    listeners.get('stream_token_received')?.();
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女');
    controller.dispose();
  });

  it('commits state when stampTerms throws (I4 independent of enrichment)', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-stamp-throw',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      stampTerms() {
        throw new Error('stamp failed');
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const state = controller.getMessageState(1);
    expect(state?.committedSpans.length).toBeGreaterThan(0);
    expect(state?.lastAppliedVersionToken).toBeDefined();

    controller.dispose();
  });

  it('ignores late stream tokens after generation final-flush', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: undefined as number | undefined } }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-late-token',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    const tokenAfterEnd = controller.getMessageState(1)?.lastAppliedVersionToken;

    // Late token without host re-opening streamingProcessor must not re-arm stream.
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    expect(controller.getMessageState(1)?.lastAppliedVersionToken).toBe(tokenAfterEnd);

    controller.dispose();
  });

  it('ignores late tokens even when streamingProcessor still holds the finished id', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    // Host bug/stale: processor still reports the finished message id after generation ended.
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-late-token-stale-processor',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    const tokenAfterEnd = controller.getMessageState(1)?.lastAppliedVersionToken;

    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);
    expect(controller.getMessageState(1)?.lastAppliedVersionToken).toBe(tokenAfterEnd);

    // Explicit stream start re-opens the generation-ended gate.
    controller.processRoots([root], 'streaming');
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    controller.dispose();
  });

  it('re-opens streaming after GENERATION_STARTED then tokens (regenerate same id)', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    // Stale processor still holds finished id — GENERATION_STARTED is the re-open signal.
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-regen-started',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // Host starts a new generation for the same message (regenerate).
    listeners.get('generation_started')?.('regenerate', {}, false);
    listeners.get('stream_token_received')?.();
    await flush();

    // Token after generation-started re-arms active streaming bookkeeping.
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    // Unstable-suffix hold: incomplete "林" must not commit mid-stream after re-open.
    root.textContent = '林';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);
    expect(controller.getMessageState(1)?.committedSpans.some((span) => span.text === '林雪')).toBe(false);
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('re-opens streaming when processor idles after end then returns (ST-like restart)', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    let processorMessageId: number | undefined = 1;
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({
        streamingProcessor: {
          get messageId() {
            return processorMessageId;
          },
        },
      }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-regen-processor-edge',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    // ST nulls streamingProcessor after finish (before or with generation_ended).
    processorMessageId = undefined;
    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // Late token with no processor must not re-arm via latest-root fallback.
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // New generation: processor set again, then tokens.
    processorMessageId = 1;
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    // Unstable-suffix hold still applies after processor-edge re-open.
    root.textContent = '林';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);
    expect(controller.getMessageState(1)?.committedSpans.some((span) => span.text === '林雪')).toBe(false);
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('does not re-arm stuck-processor msg2 after msg1 ended idle (per-id eligibility)', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    let processorMessageId: number | undefined = 1;
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({
        streamingProcessor: {
          get messageId() {
            return processorMessageId;
          },
        },
      }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-multi-msg-idle-scope',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1"><div class="mes_text">林雪说了很久</div></div>
        <div id="message-2" class="mes" mesid="2"><div class="mes_text">林雪又出现了</div></div>
      </main>
    `;

    // Msg1 streams and ends with processor idle (ST-like).
    const root1 = document.querySelector('#message-1 .mes_text')!;
    processorMessageId = 1;
    controller.processRoots([root1], 'streaming');
    processorMessageId = undefined;
    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // Msg2 streams while msg1's idle eligibility still exists; ends with stuck processor.
    const root2 = document.querySelector('#message-2 .mes_text')!;
    processorMessageId = 2;
    controller.processRoots([root2], 'streaming');
    expect(controller.getMessageState(2)?.streamingActive).toBe(true);
    // Stuck processor at end (never idles for msg2).
    listeners.get('generation_ended')?.(2);
    await flush();
    expect(controller.getMessageState(2)?.streamingActive).toBe(false);

    // Late token still reporting finished msg2 must NOT re-arm (global idle must not leak).
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(2)?.streamingActive).toBe(false);
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    controller.dispose();
  });

  it('does not re-open on dry-run GENERATION_STARTED', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-dry-run-started',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    listeners.get('generation_ended')?.(1);
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // Dry-run generation start must not clear the ended gate.
    listeners.get('generation_started')?.('regenerate', {}, true);
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(false);

    // Non-dry-run still re-opens.
    listeners.get('generation_started')?.('regenerate', {}, false);
    listeners.get('stream_token_received')?.();
    await flush();
    expect(controller.getMessageState(1)?.streamingActive).toBe(true);

    controller.dispose();
  });

  it('self-heals unstamped kept terms on keep-only reprocess', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const REGISTRY = 'data-dao-registry-key';
    const KIND = 'data-term-kind';
    const controller = createStreamingHighlightController({
      widgetId: 'w-stamp-heal',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      stampTerms(scanRoot, createdTerms) {
        // Mirror production: stamp createdTerms then self-heal missing registry keys.
        const stampOne = (term: Element) => {
          if (term.hasAttribute(REGISTRY)) {
            return;
          }
          if (term.getAttribute('data-term-id') !== 'character:林雪') {
            return;
          }
          term.setAttribute(REGISTRY, 'w-stamp-heal::character:林雪');
          term.setAttribute(KIND, 'character');
        };
        for (const term of createdTerms ?? []) {
          stampOne(term);
        }
        scanRoot.querySelectorAll('dao-term').forEach((term) => {
          if (term.getAttribute('data-dao-widget-id') === 'w-stamp-heal') {
            stampOne(term);
          }
        });
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');
    const term = root.querySelector('dao-term');
    expect(term?.getAttribute(REGISTRY)).toBe('w-stamp-heal::character:林雪');
    expect(term?.getAttribute(KIND)).toBe('character');

    // Simulate prior stamp failure / stripped enrichment on a kept node.
    term?.removeAttribute(REGISTRY);
    term?.removeAttribute(KIND);
    expect(term?.hasAttribute(REGISTRY)).toBe(false);

    // Keep-only path (rootMatches) must still self-heal via stampTerms(root, []).
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')).toBe(term);
    expect(term?.getAttribute(REGISTRY)).toBe('w-stamp-heal::character:林雪');
    expect(term?.getAttribute(KIND)).toBe('character');

    controller.dispose();
  });

  it('passes createdTerms to stampTerms on constructive apply', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const stampCalls: Array<readonly Element[] | undefined> = [];
    const controller = createStreamingHighlightController({
      widgetId: 'w-stamp-created',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      stampTerms(_root, createdTerms) {
        stampCalls.push(createdTerms);
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');

    expect(stampCalls.length).toBeGreaterThanOrEqual(1);
    const firstStamp = stampCalls[0];
    expect(firstStamp).toBeDefined();
    expect(firstStamp!.length).toBeGreaterThanOrEqual(1);
    expect(firstStamp![0]?.textContent).toBe('林雪');

    // Keep-only reprocess via rootMatches still stamps with [] for self-heal.
    const stampsBefore = stampCalls.length;
    controller.processRoots([root], 'reconcile');
    expect(stampCalls.length).toBe(stampsBefore + 1);
    expect(stampCalls[stampCalls.length - 1]).toEqual([]);

    controller.dispose();
  });

  it('keeps streamingActive after successful mid-stream reconcile retry', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    let applyCalls = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-retry-ok',
      root: document.body,
      scanRules,
      matcher: shortMatcher,
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans(options) {
        applyCalls += 1;
        if (applyCalls === 1) {
          // First streaming pass fails → one-shot reconcile retry.
          return {
            status: 'fallback-needed',
            reason: 'test-forced-first-apply',
            termsCleaned: true,
          };
        }
        return applyCommittedSpans(options);
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');

    expect(applyCalls).toBe(2);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const state = controller.getMessageState(1);
    expect(state?.streamingActive).toBe(true);
    expect(state?.committedSpans.some((span) => span.text === '林雪')).toBe(true);
    expect(state?.lastAppliedVersionToken).toBeDefined();

    controller.dispose();
  });

  it('preserves kept terms across a pre-insert reconcile retry', () => {
    const { bridge } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.innerHTML = [
      '<dao-term data-dao-widget-id="w-keep-retry" data-term-id="character:林雪">林雪</dao-term>',
      '说了境界体系，后面还有很长一段文字',
    ].join('');
    const kept = root.querySelector('dao-term');
    let applyCalls = 0;
    const controller = createStreamingHighlightController({
      widgetId: 'w-keep-retry',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans(options) {
        applyCalls += 1;
        if (applyCalls === 1) {
          return {
            status: 'fallback-needed',
            reason: 'test-pre-insert-failure',
            termsCleaned: false,
          };
        }
        return applyCommittedSpans(options);
      },
    });

    controller.processRoots([root], 'streaming');

    expect(applyCalls).toBe(2);
    expect(root.querySelectorAll('dao-term')).toHaveLength(2);
    expect(root.querySelector('dao-term')).toBe(kept);

    controller.dispose();
  });

  it('prunes detached message state during refresh', () => {
    const { bridge } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-detached-retention',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });
    const root = document.querySelector('#message-1 .mes_text')!;

    controller.processRoots([root], 'reconcile');
    expect(controller.getMessageState(1)).toBeDefined();

    document.querySelector('#message-1')!.remove();
    controller.refreshAll();

    expect(controller.getMessageState(1)).toBeUndefined();
    controller.dispose();
  });

  it('refresh sweeps blank widget terms even when their message root is not scanned', () => {
    const { bridge } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-blank-sweep',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    // A widget-owned term whose light DOM was emptied to whitespace (clickable
    // underlined stub) inside a message that no longer matches the scan root
    // selector — e.g. host rewrote the covered text while the message was hidden.
    const orphan = document.createElement('div');
    orphan.className = 'non-message';
    orphan.innerHTML = '<span class="text_segment">  </span>';
    const blankTerm = document.createElement('dao-term');
    blankTerm.setAttribute('data-dao-widget-id', 'w-blank-sweep');
    blankTerm.setAttribute('data-term-id', 'character:林雪');
    blankTerm.textContent = ' \n ';
    orphan.append(blankTerm);
    document.body.append(orphan);

    controller.refreshAll();

    expect(blankTerm.isConnected).toBe(false);
    // The unwrapped whitespace content stays in place (no text loss).
    expect(orphan.textContent).toBe('   \n ');
    expect(orphan.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('bounds retained inactive message state and rehydrates an evicted root on mutation', async () => {
    document.body.innerHTML = `<main id="chat">${Array.from({ length: 129 }, (_, index) => {
      const messageId = index + 1;
      return `<div id="message-${messageId}" class="mes" mesid="${messageId}"><div class="mes_text">普通消息</div></div>`;
    }).join('')}</main>`;
    const { bridge } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-bounded-retention',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });

    controller.processRoots(document.querySelectorAll<Element>('.mes_text'), 'reconcile');

    expect(controller.getMessageState(1)).toBeUndefined();
    expect(controller.getMessageState(129)).toBeDefined();

    const evictedRoot = document.querySelector('#message-1 .mes_text')!;
    evictedRoot.textContent = '林雪再次出现';
    controller.handleMutations([{
      type: 'childList',
      target: evictedRoot,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(controller.getMessageState(1)).toBeDefined();
    expect(evictedRoot.querySelector('dao-term')?.textContent).toBe('林雪');
    controller.dispose();
  });

  it('keeps a blank term while the message is ineligible and sweeps it on refresh (default rules + eligibility flip)', () => {
    const defaultRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const { bridge, hidden } = createEligibilityFlipBridge();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules: defaultRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-flip',
      root: document.body,
      scanRules: defaultRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    const messageElement = document.querySelector('#message-1')!;

    root.textContent = '林雪出现';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    // Host hides the message mid-lifecycle: bridge metadata and DOM both flip.
    hidden.value = true;
    messageElement.setAttribute('hidden', '');
    // Host then rewrites the covered text to whitespace inside the live term.
    const term = root.querySelector('dao-term')!;
    term.textContent = ' \n ';
    controller.handleMutations([{
      type: 'characterData',
      target: term.firstChild as Node,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);

    // Ineligible roots are not reconciled: the blank stub persists (the exact
    // residue the production build left behind until refresh).
    expect(term.isConnected).toBe(true);
    expect(term.textContent).toBe(' \n ');

    // Unhide + refresh: the sweep must remove the blank term with content intact.
    hidden.value = false;
    messageElement.removeAttribute('hidden');
    controller.refreshAll();

    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe(' \n 出现');
    controller.dispose();
  });

  it('resumes correct highlighting after eligibility flips back mid-stream (default rules)', async () => {
    (globalThis as { SillyTavern?: unknown }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    };
    const defaultRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const { bridge, hidden } = createEligibilityFlipBridge();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules: defaultRules,
      tavernBridge: bridge,
    });
    const controller = createStreamingHighlightController({
      widgetId: 'w-flip-resume',
      root: document.body,
      scanRules: defaultRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
    });
    const root = document.querySelector('#message-1 .mes_text')!;

    // Text long enough that 林雪 ends before the unstable streaming tail.
    root.textContent = '林雪出现很久';
    controller.processRoots([root], 'streaming');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    // Host hides the message; its rewrite is not reconciled while ineligible.
    hidden.value = true;
    document.querySelector('#message-1')!.setAttribute('hidden', '');
    // Host appends text AFTER the live term (term element survives the write).
    root.lastChild!.textContent = `${root.lastChild!.textContent}很久`;
    controller.handleMutations([{
      type: 'characterData',
      target: root.lastChild as Node,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();
    // Stale term from the pre-hide snapshot stays; no corruption.
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪出现很久很久');

    // Unhide + host rewrite: the message reconciles and re-applies cleanly.
    hidden.value = false;
    document.querySelector('#message-1')!.removeAttribute('hidden');
    root.textContent = '林雪说话很久很久';
    controller.handleMutations([{
      type: 'childList',
      target: root,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    } as MutationRecord]);
    await flush();

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪说话很久很久');
    controller.dispose();
  });

  it('replaces the matcher in place and reconciles eligible roots exactly once', () => {
    const root = document.querySelector<HTMLElement>('#message-1 .mes_text')!;
    root.textContent = '雪女出现';
    const { bridge } = createBridgeWithListeners();
    const eventBridge = createTavernEventBridge(bridge);
    const binding = createMessageBindingResolver({
      root: document.body,
      scanRules,
      tavernBridge: bridge,
    });
    const applySpans = vi.fn(applyCommittedSpans);
    const controller = createStreamingHighlightController({
      widgetId: 'w-replace-matcher',
      root: document.body,
      scanRules,
      matcher: createTermMatcher(termIndex),
      tavernBridge: bridge,
      binding,
      eventBridge,
      applySpans,
    });
    const workshopMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        id: 'workshop:snow',
        title: '雪女',
        terms: ['雪女'],
        priority: 0,
      }],
    });

    controller.replaceMatcher(workshopMatcher);

    expect(root.querySelector('dao-term')?.textContent).toBe('雪女');
    expect(applySpans).toHaveBeenCalledTimes(1);

    controller.replaceMatcher(workshopMatcher);

    expect(root.querySelectorAll('dao-term')).toHaveLength(1);
    expect(applySpans).toHaveBeenCalledTimes(1);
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

  it('stops every host subscription at most once across manual stop and dispose', () => {
    const stopsByEvent = new Map<string, ReturnType<typeof vi.fn>>();
    const tavernBridge: TavernBridge = {
      tavern_events: {
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_SWIPED: 'message_swiped',
      },
      eventOn: vi.fn((event: string) => {
        const stop = vi.fn();
        stopsByEvent.set(event, stop);
        return { stop };
      }),
    };
    const bridge = createTavernEventBridge(tavernBridge);
    const stopToken = bridge.onToken(() => {});
    const stopInvalidated = bridge.onMessageInvalidated(() => {});

    stopToken();
    stopToken();
    stopInvalidated();
    stopInvalidated();
    bridge.dispose();
    bridge.dispose();

    expect(stopsByEvent.size).toBe(5);
    for (const stop of stopsByEvent.values()) {
      expect(stop).toHaveBeenCalledTimes(1);
    }
  });

  it('subscribes generation finalization first and exposes the host id as an untrusted hint', () => {
    let hostListener: ((...args: unknown[]) => void) | undefined;
    const eventOn = vi.fn((
      _event: string,
      _listener: (...args: unknown[]) => void,
    ): void => {});
    const eventMakeFirst = vi.fn((
      _event: string,
      listener: (...args: unknown[]) => void,
    ) => {
      hostListener = listener;
      return { stop: vi.fn() };
    });
    const bridge = createTavernEventBridge({
      tavern_events: { GENERATION_ENDED: 'generation_ended' },
      eventOn,
      eventMakeFirst,
    });
    const listener = vi.fn();

    bridge.onEnded(listener);
    hostListener?.('2');

    expect(eventMakeFirst).toHaveBeenCalledWith('generation_ended', expect.any(Function));
    expect(eventOn).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith({ messageIdHint: 2 });
    bridge.dispose();
  });
});
