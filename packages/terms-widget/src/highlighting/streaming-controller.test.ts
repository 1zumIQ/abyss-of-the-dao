import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCommittedSpans } from './dom-applier';
import {
  createStreamingHighlightController,
  type StreamingHighlightController,
  type StreamingHighlightControllerOptions,
} from './streaming-controller';
import {
  createTavernEventBridge,
  type StreamEventBridge,
} from '../adapters/silly-tavern/tavern-event-bridge';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@daoyuan/content/terms/index';
import {
  connectTavernHelper,
  createHostOperationScope,
  type TavernHelperGlobals,
} from '@daoyuan/tavern-runtime/host-operations';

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

const tavernEvents = {
  STREAM_TOKEN_RECEIVED: 'stream_token_received',
  GENERATION_STARTED: 'generation_started',
  GENERATION_ENDED: 'generation_ended',
  GENERATION_STOPPED: 'generation_stopped',
  CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
  MESSAGE_UPDATED: 'message_updated',
  MESSAGE_EDITED: 'message_edited',
  MESSAGE_SWIPED: 'message_swiped',
  MORE_MESSAGES_LOADED: 'more_messages_loaded',
};

/** Reports `messageId` as SillyTavern's active streaming message. */
function streamingMessage(messageId: number): void {
  vi.stubGlobal('SillyTavern', { getContext: () => ({ streamingProcessor: { messageId } }) });
}

function createBridgeWithListeners(): {
  bridge: TavernHelperGlobals;
  listeners: Map<string, (...args: unknown[]) => void>;
} {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const bridge: TavernHelperGlobals = {
    tavern_events: tavernEvents,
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
  bridge: TavernHelperGlobals;
  listeners: Map<string, (...args: unknown[]) => void>;
  hidden: { value: boolean };
} {
  const { bridge: baseBridge, listeners } = createBridgeWithListeners();
  const hidden = { value: false };
  const bridge: TavernHelperGlobals = {
    ...baseBridge,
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

const shortTermIndex: TermIndex = {
  ...termIndex,
  records: [{ ...termIndex.records[0], terms: ['林雪'] }],
};

function createController(
  bridge: TavernHelperGlobals,
  overrides: Partial<StreamingHighlightControllerOptions>,
) {
  const rules = overrides.scanRules ?? scanRules;
  const tavernHelper = connectTavernHelper(bridge);
  return createStreamingHighlightController({
    widgetId: 'w-stream',
    root: document.body,
    scanRules: rules,
    matcher: createTermMatcher(termIndex),
    tavernHelper,
    eventBridge: createTavernEventBridge(createHostOperationScope({ operation: 'test instance' }), tavernHelper),
    ...overrides,
  });
}

function mutation(target: Node, type: 'childList' | 'characterData' = 'childList'): MutationRecord {
  return {
    type, target,
    addedNodes: [] as unknown as NodeList,
    removedNodes: [] as unknown as NodeList,
    previousSibling: null,
    nextSibling: null,
    attributeName: null,
    attributeNamespace: null,
    oldValue: null,
  } as MutationRecord;
}

/**
 * Waits until the controller has run the snapshot work queued so far. Its
 * scheduler drains pending message work, then root work, in one pass, so a
 * mutation on an anonymous probe root queued now is reconciled no earlier than
 * that work; the probe's highlight proves the earlier work has run. The probe
 * sits before the chat, so it never becomes the latest eligible root.
 */
async function drainScheduledWork(controller: StreamingHighlightController): Promise<void> {
  const probe = document.createElement('div');
  probe.className = 'mes_text';
  probe.textContent = '境界';
  document.body.prepend(probe);
  controller.handleMutations([mutation(probe)]);
  await vi.waitFor(() => expect(probe.querySelector('dao-term')).not.toBeNull());
  probe.remove();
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
    streamingMessage(1);

    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-stream',
      stampTerms: committedPass,
    });

    // Tokens arrive before the host DOM commit. No highlighting happens during that gap.
    listeners.get('stream_token_received')?.();
    expect(document.querySelector('dao-term')).toBeNull();

    document.querySelector('#message-1 .mes_text')!.textContent = '林雪出现';
    // Simulate host DOM commit after the token event.
    controller.handleMutations([mutation(document.querySelector('#message-1 .mes_text')!)]);
    await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());

    // Final flush commits remaining unstable matches.
    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => {
      expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
    });

    controller.dispose();
  });

  it('uses paint-only spans during streaming and hydrates interactive terms on final flush', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    streamingMessage(1);
    const paint = vi.fn((
      _messageId: number,
      _snapshot: unknown,
      spans: readonly unknown[],
    ) => ({
      status: 'painted' as const,
      paintedSpanCount: spans.length,
    }));
    const clear = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-paint-stream',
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
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => {
      expect(paint).toHaveBeenCalledWith(1, expect.anything(), [expect.objectContaining({ text: '林雪' })]);
    });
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
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(paint).toHaveBeenCalledTimes(1));
    expect(clear).not.toHaveBeenCalled();

    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => {
      expect(clear).toHaveBeenCalledWith(1);
      expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    });
    controller.dispose();
  });

  it('paints a term at the end of a closed semantic run before final flush', async () => {
    const { bridge } = createBridgeWithListeners();
    streamingMessage(1);
    const paint = vi.fn((
      _messageId: number,
      _snapshot: unknown,
      spans: readonly { text: string; runId: string }[],
    ) => ({
      status: 'painted' as const,
      paintedSpanCount: spans.length,
    }));
    const controller = createController(bridge, {
      widgetId: 'w-closed-run',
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
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => {
      expect(paint.mock.calls.at(-1)?.[2]).toEqual([
        expect.objectContaining({ text: '林雪' }),
      ]);
    });
    controller.dispose();
  });

  it('hydrates before post-response MVU work when SillyTavern emits chat.length at generation end', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    streamingMessage(1);
    const clear = vi.fn();
    const paint = vi.fn((
      _messageId: number,
      _snapshot: unknown,
      spans: readonly unknown[],
    ) => ({
      status: 'painted' as const,
      paintedSpanCount: spans.length,
    }));
    const controller = createController(bridge, {
      widgetId: 'w-mvu-boundary',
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
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(paint).toHaveBeenCalledOnce());

    expect(root.querySelector('dao-term')).toBeNull();

    // Current SillyTavern calls GENERATION_ENDED with chat.length (2), while
    // the completed assistant message is zero-based mesid=1. MVU starts from
    // the subsequent awaited MESSAGE_RECEIVED listener, so hydration must
    // already happen at this boundary without waiting for MVU's rerender.
    listeners.get('generation_ended')?.(2);
    await vi.waitFor(() => {
      expect(clear).toHaveBeenCalledWith(1);
      expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    });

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
    const controller = createController(bridge, {
      widgetId: 'w-final-root-safety',
    });

    const root1 = document.querySelector('#message-1 .mes_text')!;
    controller.processRoots([root1], 'streaming');
    document.querySelector('#message-1')!.remove();

    listeners.get('generation_ended')?.(1);
    await drainScheduledWork(controller);

    expect(document.querySelector('#message-2 dao-term')).toBeNull();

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

    const controller = createController(bridge, {
      widgetId: 'w-stream',
    });

    document.querySelector('#message-2 .mes_text')!.textContent = '林雪来了';
    listeners.get('message_updated')?.(2);
    await vi.waitFor(() => {
      expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪');
    });
    expect(document.querySelector('#message-1 dao-term')).toBeNull();

    document.querySelector('#message-2 .mes_text')!.textContent = '境界体系';
    listeners.get('message_swiped')?.(2);
    await vi.waitFor(() => {
      expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('境界体系');
    });
    controller.dispose();
  });

  it('treats GENERATION_STOPPED as best-effort reconcile, not canonical final flush', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    streamingMessage(1);
    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-stream',
      stampTerms: committedPass,
    });

    listeners.get('stream_token_received')?.();
    document.querySelector('#message-1 .mes_text')!.textContent = '林雪';
    controller.handleMutations([mutation(document.querySelector('#message-1 .mes_text')!.firstChild!, 'characterData')]);
    await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());

    listeners.get('generation_stopped')?.();
    // Best-effort reconcile should still surface committed matches.
    await vi.waitFor(() => {
      expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
    });
    controller.dispose();
  });

  it('preserves live terms and host text when a snapshot exceeds its budget, then recovers', () => {
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, {
      widgetId: 'w-budget',
      budget: { maxSegmentsPerSnapshot: 1 },
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root]);
    const term = root.querySelector('dao-term');
    expect(term?.textContent).toBe('林雪');

    root.append(
      Object.assign(document.createElement('span'), { className: 'text_segment', textContent: '出' }),
      Object.assign(document.createElement('span'), { className: 'text_segment', textContent: '现' }),
    );
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')).toBe(term);
    expect(root.textContent).toBe('林雪出现');

    root.textContent = '林雪';
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    controller.dispose();
  });

  it('leaves editable text alone and restores highlighting when it becomes eligible again', () => {
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, { widgetId: 'w-skip' });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    root.setAttribute('contenteditable', 'true');
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')).toBeNull();

    root.removeAttribute('contenteditable');
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    root.setAttribute('contenteditable', 'true');
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');
    controller.dispose();
  });

  it('preserves host text after a failed apply and continues the streaming tail when apply recovers', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    let blocked = true;
    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-fail',
      applySpans(options) {
        return blocked
          ? { status: 'fallback-needed', reason: 'host-rewrite', termsCleaned: false }
          : applyCommittedSpans(options);
      },
      stampTerms: committedPass,
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪出现很久';
    controller.processRoots([root], 'streaming');
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪出现很久');

    blocked = false;
    root.textContent = '林雪';
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());
    expect(root.querySelector('dao-term')).toBeNull();

    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    controller.dispose();
  });

  it.each(['generation_ended', 'generation_stopped'])('reconciles later host edits after failed %s hydration', async (event) => {
    const { bridge, listeners } = createBridgeWithListeners();
    let blocked = true;
    const applySpans = vi.fn((options: Parameters<typeof applyCommittedSpans>[0]) => (
      blocked
        ? { status: 'fallback-needed' as const, reason: 'host-rewrite', termsCleaned: false }
        : applyCommittedSpans(options)
    ));
    const controller = createController(bridge, {
      widgetId: 'w-final-fail',
      applySpans,
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root], 'streaming');
    const appliesBeforeHydration = applySpans.mock.calls.length;
    listeners.get(event)?.(1);
    // The hydration pass ends synchronously after its last apply attempt.
    await vi.waitFor(() => {
      expect(applySpans.mock.calls.length).toBeGreaterThan(appliesBeforeHydration);
    });
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');

    blocked = false;
    root.textContent = '境界';
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('境界'));
    controller.dispose();
  });

  it('clears term highlights when the desired span set becomes empty', () => {
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, {
      widgetId: 'w-empty',
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    root.textContent = '没有术语';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('没有术语');

    controller.dispose();
  });

  it.each(['streaming', 'reconcile'] as const)('reuses existing term nodes on identical %s processing', (mode) => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher(shortTermIndex);
    const controller = createController(bridge, {
      widgetId: 'w-noop',
      matcher: shortMatcher,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const termNode = root.querySelector('dao-term');

    controller.processRoots([root], mode);
    expect(root.querySelector('dao-term')).toBe(termNode);

    controller.dispose();
  });

  it('reuses existing term nodes when the host appends text', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher(shortTermIndex);
    const controller = createController(bridge, {
      widgetId: 'w-pure-append-noop',
      matcher: shortMatcher,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了';
    controller.processRoots([root], 'streaming');
    const termNode = root.querySelector('dao-term');
    expect(termNode?.textContent).toBe('林雪');

    root.append(document.createTextNode('很久'));
    controller.processRoots([root], 'streaming');

    expect(root.querySelector('dao-term')).toBe(termNode);
    expect(root.textContent).toBe('林雪说了很久');

    controller.dispose();
  });

  it('controller-owned recovery re-applies when same-text rewrite drops live terms', async () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher(shortTermIndex);
    let applies = 0;
    let hostWrites = 0;
    const controller = createController(bridge, {
      widgetId: 'w-structural-recover',
      matcher: shortMatcher,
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

    await vi.waitFor(() => {
      expect(hostWrites).toBeGreaterThanOrEqual(1);
      expect(applies).toBeGreaterThanOrEqual(2);
      expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    });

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
    let applies = 0;
    let hostWrites = 0;
    const controller = createController(bridge, {
      widgetId: 'w-after-dom-write',
      matcher: shortMatcher,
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

    // Recovery must drive at least one more apply for the rewritten stream text.
    await vi.waitFor(() => {
      expect(hostWrites).toBeGreaterThanOrEqual(1);
      expect(applies).toBeGreaterThanOrEqual(2);
      expect(root.textContent).toContain('境界');
      const terms = Array.from(root.querySelectorAll('dao-term')).map((el) => el.textContent);
      expect(terms).toEqual(expect.arrayContaining(['林雪', '境界']));
    });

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
    let applies = 0;
    let hostWrites = 0;
    const controller = createController(bridge, {
      widgetId: 'w-idle-no-recover',
      matcher: shortMatcher,
      applySpans: (opts) => {
        // Count applies to the message only, not to the scheduler probe.
        if (opts.root.closest('#message-1')) applies += 1;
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
    await drainScheduledWork(controller);

    // Without an active stream, text divergence must not schedule recovery applies.
    expect(applies).toBe(1);
    expect(root.textContent).toBe('林雪与境界相关说了很久');
    expect(root.querySelector('dao-term')).toBeNull();

    controller.dispose();
  });

  it('reapplies identical committed spans after a same-text host rewrite drops live terms', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher(shortTermIndex);
    let domWrites = 0;
    const controller = createController(bridge, {
      widgetId: 'w-same-text-rewrite',
      matcher: shortMatcher,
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
    streamingMessage(1);
    // Short terms so first stream tick can commit mid-stream.
    const shortMatcher = createTermMatcher(shortTermIndex);
    const controller = createController(bridge, {
      widgetId: 'w-rewrite',
      matcher: shortMatcher,
    });

    listeners.get('stream_token_received')?.();
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说';
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    const previousTerm = root.querySelector('dao-term');

    // Host pure-append rewrite destroys dao-term nodes (Tavern innerHTML model).
    root.innerHTML = '林雪说话了很久';
    listeners.get('stream_token_received')?.();
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    expect(root.textContent).toBe('林雪说话了很久');
    expect(previousTerm?.isConnected).toBe(false);

    controller.dispose();
  });

  it('commits cross-token term after incomplete stream with fade wrappers', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    streamingMessage(1);
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪', '广寒宫圣女'],
      }],
    });
    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-fade',
      matcher: shortMatcher,
      stampTerms: committedPass,
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    listeners.get('stream_token_received')?.();
    root.innerHTML = '<span class="text_segment">广</span><span class="text_segment">寒</span>';
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());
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
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女'));
    controller.dispose();
  });

  it('preserves reusable highlights when enrichment throws', () => {
    const { bridge } = createBridgeWithListeners();
    const shortMatcher = createTermMatcher(shortTermIndex);
    const controller = createController(bridge, {
      widgetId: 'w-stamp-throw',
      matcher: shortMatcher,
      stampTerms() {
        throw new Error('stamp failed');
      },
    });

    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'reconcile');

    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    const term = root.querySelector('dao-term');
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')).toBe(term);
    expect(root.textContent).toBe('林雪说了很久');

    controller.dispose();
  });

  it.each(['idle processor', 'stuck processor', 'dry-run generation'])('ignores late tokens after final hydration with %s', async (scenario) => {
    const { bridge, listeners } = createBridgeWithListeners();
    vi.stubGlobal('SillyTavern', {
      getContext: () => ({ streamingProcessor: { messageId: scenario === 'idle processor' ? undefined : 1 } }),
    });
    const controller = createController(bridge, { widgetId: 'w-late-token' });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪出现很久';
    controller.processRoots([root], 'streaming');
    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    const term = root.querySelector('dao-term');

    if (scenario === 'dry-run generation') {
      listeners.get('generation_started')?.('regenerate', {}, true);
    }
    listeners.get('stream_token_received')?.();
    root.append('境界');
    controller.handleMutations([mutation(root)]);

    // An accidentally reopened stream would delay this complete trailing term.
    await vi.waitFor(() => {
      expect(Array.from(root.querySelectorAll('dao-term'), (node) => node.textContent)).toEqual(['林雪', '境界']);
    });
    expect(root.querySelector('dao-term')).toBe(term);
    expect(root.textContent).toBe('林雪出现很久境界');
    controller.dispose();
  });

  it.each(['generation started', 'processor restarted', 'explicit streaming'])('defers the new tail until final hydration after %s', async (signal) => {
    const { bridge, listeners } = createBridgeWithListeners();
    let processorMessageId: number | undefined = 1;
    vi.stubGlobal('SillyTavern', {
      getContext: () => ({ streamingProcessor: { messageId: processorMessageId } }),
    });
    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, { widgetId: 'w-regenerate', stampTerms: committedPass });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪出现很久';
    controller.processRoots([root], 'streaming');
    if (signal === 'processor restarted') processorMessageId = undefined;
    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));

    root.textContent = '林雪';
    if (signal === 'explicit streaming') {
      controller.processRoots([root], 'streaming');
    } else {
      if (signal === 'generation started') listeners.get('generation_started')?.('regenerate', {}, false);
      processorMessageId = 1;
      listeners.get('stream_token_received')?.();
      committedPass.mockClear();
      controller.handleMutations([mutation(root)]);
      await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());
    }
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');

    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    controller.dispose();
  });

  it('keeps final hydration for a stuck processor separate from another message ending idle', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1"><div class="mes_text">林雪说了很久</div></div>
        <div id="message-2" class="mes" mesid="2"><div class="mes_text">林雪又出现了</div></div>
      </main>
    `;
    const { bridge, listeners } = createBridgeWithListeners();
    let processorMessageId: number | undefined = 1;
    vi.stubGlobal('SillyTavern', {
      getContext: () => ({ streamingProcessor: { messageId: processorMessageId } }),
    });
    const controller = createController(bridge, { widgetId: 'w-multi-message' });
    const root1 = document.querySelector('#message-1 .mes_text')!;
    const root2 = document.querySelector('#message-2 .mes_text')!;
    controller.processRoots([root1], 'streaming');
    processorMessageId = undefined;
    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root1.querySelector('dao-term')?.textContent).toBe('林雪'));
    const term1 = root1.querySelector('dao-term');

    processorMessageId = 2;
    controller.processRoots([root2], 'streaming');
    listeners.get('generation_ended')?.(2);
    await vi.waitFor(() => expect(root2.querySelector('dao-term')?.textContent).toBe('林雪'));
    listeners.get('stream_token_received')?.();
    root2.textContent = '境界';
    controller.handleMutations([mutation(root2)]);

    await vi.waitFor(() => expect(root2.querySelector('dao-term')?.textContent).toBe('境界'));
    expect(root1.querySelector('dao-term')).toBe(term1);
    controller.dispose();
  });

  it('enriches newly created and reused highlights without replacing their nodes', () => {
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, {
      widgetId: 'w-enrichment',
      stampTerms(root, createdTerms) {
        for (const term of createdTerms?.length ? createdTerms : root.querySelectorAll('dao-term')) {
          term.setAttribute('aria-label', '查看角色详情');
        }
      },
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root]);
    const term = root.querySelector('dao-term');
    expect(term?.getAttribute('aria-label')).toBe('查看角色详情');

    term?.removeAttribute('aria-label');
    controller.processRoots([root]);
    expect(root.querySelector('dao-term')).toBe(term);
    expect(term?.getAttribute('aria-label')).toBe('查看角色详情');
    controller.dispose();
  });

  it('continues streaming after a successful reconcile retry', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    let firstApply = true;
    // Every committed snapshot pass offers its root for enrichment.
    const committedPass = vi.fn();
    const controller = createController(bridge, {
      widgetId: 'w-retry-ok',
      applySpans(options) {
        if (firstApply) {
          firstApply = false;
          return { status: 'fallback-needed', reason: 'host-rewrite', termsCleaned: true };
        }
        return applyCommittedSpans(options);
      },
      stampTerms: committedPass,
    });
    const root = document.querySelector('#message-1 .mes_text')!;
    root.textContent = '林雪说了很久';
    controller.processRoots([root], 'streaming');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');

    root.textContent = '境界';
    committedPass.mockClear();
    controller.handleMutations([mutation(root)]);
    await vi.waitFor(() => expect(committedPass).toHaveBeenCalledOnce());
    expect(root.querySelector('dao-term')).toBeNull();

    listeners.get('generation_ended')?.(1);
    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('境界'));
    controller.dispose();
  });

  it('preserves kept terms across a pre-insert reconcile retry', () => {
    const { bridge } = createBridgeWithListeners();
    const root = document.querySelector('#message-1 .mes_text')!;
    root.innerHTML = [
      '<dao-term data-dao-widget-id="w-keep-retry" data-term-id="character:林雪">林雪</dao-term>',
      '说了境界体系，后面还有很长一段文字',
    ].join('');
    const kept = root.querySelector('dao-term');
    let applyCalls = 0;
    const controller = createController(bridge, {
      widgetId: 'w-keep-retry',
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

  it('highlights a replacement root for the same message after the old root is detached', async () => {
    const { bridge, listeners } = createBridgeWithListeners();
    const controller = createController(bridge, { widgetId: 'w-detached' });
    const message = document.querySelector('#message-1')!;
    const root = message.querySelector('.mes_text')!;
    root.textContent = '林雪';
    controller.processRoots([root]);
    const detachedTerm = root.querySelector('dao-term');

    message.remove();
    controller.refreshAll();
    const replacement = message.cloneNode(true) as Element;
    replacement.querySelector('.mes_text')!.textContent = '境界';
    document.querySelector('#chat')!.append(replacement);
    listeners.get('message_updated')?.(1);

    await vi.waitFor(() => expect(replacement.querySelector('dao-term')?.textContent).toBe('境界'));
    expect(root.querySelector('dao-term')).toBe(detachedTerm);
    controller.dispose();
  });

  it('refresh sweeps blank widget terms even when their message root is not scanned', () => {
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, {
      widgetId: 'w-blank-sweep',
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

  it('sweeps blank widget terms inside the host DOM write boundary', () => {
    const { bridge } = createBridgeWithListeners();
    const orphan = document.createElement('div');
    orphan.className = 'non-message';
    const blankTerm = document.createElement('dao-term');
    blankTerm.setAttribute('data-dao-widget-id', 'w-blank-write');
    blankTerm.setAttribute('data-term-id', 'character:林雪');
    blankTerm.textContent = ' \n ';
    orphan.append(blankTerm);
    document.body.append(orphan);
    let unwrappedInsideWrite = false;
    const controller = createController(bridge, {
      widgetId: 'w-blank-write',
      withDomWrite: (write) => {
        const connectedBefore = blankTerm.isConnected;
        const result = write();
        if (connectedBefore && !blankTerm.isConnected) unwrappedInsideWrite = true;
        return result;
      },
    });

    controller.refreshAll();

    expect(blankTerm.isConnected).toBe(false);
    expect(unwrappedInsideWrite).toBe(true);
    controller.dispose();
  });

  it('releases old inactive paint resources and still highlights an evicted message', async () => {
    document.body.innerHTML = `<main id="chat">${Array.from({ length: 150 }, (_, index) => {
      const messageId = index + 1;
      return `<div id="message-${messageId}" class="mes" mesid="${messageId}"><div class="mes_text">林雪出现很久</div></div>`;
    }).join('')}</main>`;
    const { bridge, listeners } = createBridgeWithListeners();
    const releasedMessageIds = new Set<number>();
    const controller = createController(bridge, {
      widgetId: 'w-bounded-retention',
      streamPainter: {
        supported: true,
        paint(_messageId, _snapshot, spans) {
          return { status: 'painted', paintedSpanCount: spans.length };
        },
        clear(messageId) { releasedMessageIds.add(messageId); },
        dispose() {},
      },
    });

    const roots = Array.from(document.querySelectorAll<Element>('.mes_text'));
    controller.processRoots(roots.slice(0, 128), 'streaming');
    // The oldest message becomes active again while newer history is loaded.
    vi.stubGlobal('SillyTavern', {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    });
    listeners.get('stream_token_received')?.();
    controller.processRoots(roots.slice(128));

    expect(releasedMessageIds.has(2)).toBe(true);
    expect(releasedMessageIds.has(128)).toBe(false);
    expect(releasedMessageIds.has(1)).toBe(false);

    const oldRoot = document.querySelector('#message-2 .mes_text')!;
    oldRoot.textContent = '林雪再次出现';
    controller.handleMutations([mutation(oldRoot)]);

    await vi.waitFor(() => expect(oldRoot.querySelector('dao-term')?.textContent).toBe('林雪'));
    controller.dispose();
  });

  it('keeps a blank term while the message is ineligible and sweeps it on refresh (default rules + eligibility flip)', () => {
    const defaultRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const { bridge, hidden } = createEligibilityFlipBridge();
    const controller = createController(bridge, {
      widgetId: 'w-flip',
      scanRules: defaultRules,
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
    controller.handleMutations([mutation(term.firstChild as Node, 'characterData')]);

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
    streamingMessage(1);
    const defaultRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);
    const { bridge, hidden } = createEligibilityFlipBridge();
    const controller = createController(bridge, {
      widgetId: 'w-flip-resume',
      scanRules: defaultRules,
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
    // An ineligible root is filtered out while the mutation is handled, so no
    // snapshot work is queued for it.
    controller.handleMutations([mutation(root.lastChild as Node, 'characterData')]);
    // Stale term from the pre-hide snapshot stays; no corruption.
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪出现很久很久');

    // Unhide + host rewrite: the message reconciles and re-applies cleanly.
    hidden.value = false;
    document.querySelector('#message-1')!.removeAttribute('hidden');
    root.textContent = '林雪说话很久很久';
    controller.handleMutations([mutation(root)]);

    await vi.waitFor(() => expect(root.querySelector('dao-term')?.textContent).toBe('林雪'));
    expect(root.textContent).toBe('林雪说话很久很久');
    controller.dispose();
  });

  it('replaces the matcher in place and reuses its highlighted nodes on repeated replacement', () => {
    const root = document.querySelector<HTMLElement>('#message-1 .mes_text')!;
    root.textContent = '雪女出现';
    const { bridge } = createBridgeWithListeners();
    const controller = createController(bridge, {
      widgetId: 'w-replace-matcher',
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
    const term = root.querySelector('dao-term');

    controller.replaceMatcher(workshopMatcher);

    expect(root.querySelectorAll('dao-term')).toHaveLength(1);
    expect(root.querySelector('dao-term')).toBe(term);
    controller.dispose();
  });
});

describe('createTavernEventBridge', () => {
  it('is a no-op bridge when host events are unavailable', () => {
    const scope = createHostOperationScope({ operation: 'test instance' });
    const bridge: StreamEventBridge = createTavernEventBridge(scope, connectTavernHelper(undefined));
    const stop = bridge.onToken(() => {
      throw new Error('should not fire');
    });
    stop();
    scope.end('disposed');
  });

  it('stops every host subscription at most once across manual stop and scope end', () => {
    const stopsByEvent = new Map<string, ReturnType<typeof vi.fn>>();
    const tavernBridge: TavernHelperGlobals = {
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
    const scope = createHostOperationScope({ operation: 'test instance' });
    const bridge = createTavernEventBridge(scope, connectTavernHelper(tavernBridge));
    const stopToken = bridge.onToken(() => {});
    const stopInvalidated = bridge.onMessageInvalidated(() => {});

    stopToken();
    stopToken();
    stopInvalidated();
    stopInvalidated();
    scope.end('disposed');
    scope.end('disposed');

    expect(stopsByEvent.size).toBe(5);
    for (const stop of stopsByEvent.values()) {
      expect(stop).toHaveBeenCalledTimes(1);
    }
  });

  it('silences host listeners that cannot be unsubscribed once the instance ends', () => {
    let hostListener: ((...args: unknown[]) => void) | undefined;
    const scope = createHostOperationScope({ operation: 'test instance' });
    const bridge = createTavernEventBridge(scope, connectTavernHelper({
      tavern_events: { STREAM_TOKEN_RECEIVED: 'stream_token_received' },
      eventOn: (_event: string, listener: (...args: unknown[]) => void) => {
        hostListener = listener;
      },
    }));
    const listener = vi.fn();

    bridge.onToken(listener);
    scope.end('disposed');
    hostListener?.();

    expect(listener).not.toHaveBeenCalled();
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
    const scope = createHostOperationScope({ operation: 'test instance' });
    const bridge = createTavernEventBridge(scope, connectTavernHelper({
      tavern_events: { GENERATION_ENDED: 'generation_ended' },
      eventOn,
      eventMakeFirst,
    }));
    const listener = vi.fn();

    bridge.onEnded(listener);
    hostListener?.('2');

    expect(eventMakeFirst).toHaveBeenCalledWith('generation_ended', expect.any(Function));
    expect(eventOn).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith({ messageIdHint: 2 });
    scope.end('disposed');
  });
});
