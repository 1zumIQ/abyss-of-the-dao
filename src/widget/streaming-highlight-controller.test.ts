import { describe, expect, it, beforeEach, jest } from '@jest/globals';
import { applyCommittedSpans } from './highlight-dom-applier';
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
          return { status: 'fallback-needed', reason: 'test-forced-first-apply' };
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
