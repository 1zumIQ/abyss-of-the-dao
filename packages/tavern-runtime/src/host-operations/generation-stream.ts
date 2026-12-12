import { isHostRecord } from './values';

type Generation = {
  failed: boolean;
  signal?: AbortSignal;
};

const DISPATCHER = Symbol.for('daoyuan.tavern.generationStreams');
type Owner = Window & { [DISPATCHER]?: ReturnType<typeof installDispatcher> };
type Emitter = { emit: (event: string, ...args: unknown[]) => unknown };
const endpoint = '/api/backends/chat-completions/generate';

function eventOutcome(frame: string): 'error' | 'done' | undefined {
  let event = '';
  const data: string[] = [];
  for (const line of frame.split('\n')) {
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /u, '');
    if (field === 'event') event = value;
    if (field === 'data') data.push(value);
  }
  if (!data.length) return;
  if (event === 'error') return 'error';
  const payload = data.join('\n');
  if (payload === '[DONE]') return 'done';
  let json: unknown;
  try { json = JSON.parse(payload); } catch { return; }
  // SillyTavern also reports an upstream failure as a frame holding only a message string.
  if (isHostRecord(json) && (json.type === 'error' || json.error || json.quota_error || json.detail
    || typeof json.message === 'string')) return 'error';
}

function observeResponse(response: Response, generation: Generation): Response {
  const mediaType = response.headers.get('content-type');
  // SillyTavern 1.19 forwards the upstream SSE bytes and status without its headers.
  if (response.status !== 200 || !response.body
    || (mediaType !== null && mediaType.split(';', 1)[0]!.trim().toLowerCase() !== 'text/event-stream')) return response;

  const decoder = new TextDecoder();
  const fragments: string[] = [];
  let trailingLF = '';
  let previousCR = false;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const decoded = decoder.decode(chunk, { stream: true });
      if (decoded) {
        const text = previousCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded;
        previousCR = decoded.endsWith('\r');
        // Only the last newline can form a separator with the next chunk.
        const frames = (trailingLF + text.replace(/\r\n?/gu, '\n')).split('\n\n');
        const last = frames.pop()!;
        for (const complete of frames) {
          fragments.push(complete);
          const outcome = eventOutcome(fragments.join(''));
          fragments.length = 0;
          if (!outcome) continue;
          // Helper can swallow a read error or return accumulated text at EOF.
          // End its reader without forwarding the provider's private error body.
          if (outcome === 'error') generation.failed = true;
          else controller.enqueue(chunk);
          controller.terminate();
          return;
        }
        trailingLF = last.endsWith('\n') ? '\n' : '';
        if (last.length > trailingLF.length) fragments.push(last.slice(0, last.length - trailingLF.length));
      }
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, response);
}

type MatchRequest = (input: RequestInfo | URL, init?: RequestInit) => Generation | undefined;

// Extensions may keep this function in their own fetch wrapper. Disconnecting
// drops its only reference to the observer and leaves the original delegate.
function forwardFetch(owner: Window) {
  const delegate = owner.fetch;
  let match: MatchRequest | undefined;
  const forward: typeof fetch = function (this: Window, ...args) {
    const generation = match?.(...args);
    const result = delegate.apply(this, args);
    return generation ? result.then(response => generation.signal ? observeResponse(response, generation) : response) : result;
  };
  owner.fetch = forward;
  return {
    observe(lookup: MatchRequest) { match = lookup; },
    release() {
      match = undefined;
      if (owner.fetch === forward) owner.fetch = delegate;
    },
  };
}

function installDispatcher(owner: Owner, emitter: Emitter) {
  const generations = new Map<string, Generation>();
  const signals = new Map<AbortSignal, Generation>();
  const prepared = new Set<() => void>();
  const emit = emitter.emit;
  const ownEmit = Object.hasOwn(emitter, 'emit');
  let handoff: Generation | undefined;
  let restoreSignal: (() => void) | undefined;
  let transport: ReturnType<typeof forwardFetch> | undefined;
  let pendingSettings = 0;
  let streaming = false;

  function endHandoff() {
    handoff = undefined;
    restoreSignal?.();
    restoreSignal = undefined;
  }

  function releaseUnusedPrompts() {
    // Each invocation has one private signal. Once all have been read, none
    // of the remaining prepared objects can be needed by an owned reader.
    if (signals.size === generations.size) for (const restore of prepared) restore();
  }

  function captureSignal(generation: Generation) {
    // In Helper's realm the next operand after generateData.prompt is
    // abortController.signal. Restore its getter before returning that very signal.
    const prototype = (owner as Window & typeof globalThis).AbortController.prototype;
    const property = Object.getOwnPropertyDescriptor(prototype, 'signal');
    const original = property?.get;
    if (!property?.configurable || !original) return;
    const get = function (this: AbortController): AbortSignal {
      endHandoff();
      const signal = original.call(this) as AbortSignal;
      generation.signal = signal;
      signals.set(signal, generation);
      releaseUnusedPrompts();
      return signal;
    };
    restoreSignal = () => {
      if (Object.getOwnPropertyDescriptor(prototype, 'signal')?.get === get) Object.defineProperty(prototype, 'signal', property);
    };
    Object.defineProperty(prototype, 'signal', { ...property, get });
  }

  function watchPrompt(data: Record<string, unknown>) {
    const property = Object.getOwnPropertyDescriptor(data, 'prompt');
    if (!property?.configurable || !property.writable || !Array.isArray(property.value)) return;
    const restore = () => {
      if (Object.getOwnPropertyDescriptor(data, 'prompt')?.get === get) Object.defineProperty(data, 'prompt', property);
      prepared.delete(restore);
    };
    const get = (): unknown => {
      // A started listener can inspect this prompt before Helper reads it.
      if (handoff && !restoreSignal) {
        restore();
        captureSignal(handoff);
      }
      return property.value;
    };
    Object.defineProperty(data, 'prompt', {
      configurable: true, enumerable: property.enumerable, get, set(value: unknown) { property.value = value; },
    });
    prepared.add(restore);
  }

  const matchRequest: MatchRequest = (input, init) => {
    const signal = init?.signal ?? (typeof input === 'object' && 'signal' in input ? input.signal : undefined);
    const generation = signal && signals.get(signal);
    if (!generation) return;
    const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : undefined);
    if (method?.toUpperCase() !== 'POST' || typeof init?.body !== 'string') return;
    const url = new URL(typeof input === 'string' ? input : 'url' in input ? input.url : input.href, owner.location.href);
    if (url.protocol !== owner.location.protocol || url.host !== owner.location.host || url.pathname !== endpoint) return;
    // The serialized POST includes the final result of any settings hooks or
    // custom toJSON. Leave both the object and the bytes supplied to fetch alone.
    let settings: unknown;
    try { settings = JSON.parse(init.body); } catch { return; }
    if (isHostRecord(settings) && settings.stream === true) return generation;
  };

  async function settingsReady(receiver: Emitter, data: Record<string, unknown>, args: unknown[]) {
    // Let a forwarding extension capture a plain delegate and install/uninstall
    // its own binding normally. Only a possible stream enables response matching.
    pendingSettings++;
    try {
      // Observation is optional: a fetch binding it cannot replace leaves the request unobserved.
      try { transport ??= forwardFetch(owner); }
      catch { transport = undefined; }
      const result = await emit.call(receiver, 'chat_completion_settings_ready', ...args);
      // Only the native serializer should evaluate a custom field getter or
      // toJSON. matchRequest reads the actual decision from the emitted bytes.
      const stream = Object.getOwnPropertyDescriptor(data, 'stream');
      if (signals.size && ('toJSON' in data || stream?.get || stream?.value === true)) {
        streaming = true;
        transport?.observe(matchRequest);
      }
      return result;
    } finally {
      if (--pendingSettings === 0 && !streaming) {
        transport?.release();
        transport = undefined;
      }
    }
  }

  function dispatch(this: Emitter, event: string, ...args: unknown[]): unknown {
    endHandoff();
    const data = args[0];
    if (event === 'chat_completion_settings_ready' && signals.size && isHostRecord(data)) {
      return settingsReady(this, data, args);
    }
    const result = emit.call(this, event, ...args);
    if (event === 'js_generation_started' && typeof data === 'string') {
      const generation = generations.get(data);
      if (generation && !generation.signal) {
        handoff = generation;
        // Helper does not await started. Never keep a missed handoff open.
        queueMicrotask(() => { if (handoff === generation) endHandoff(); });
      }
    } else if (event === 'generate_after_data' && args[1] !== true && isHostRecord(data)) {
      return Promise.resolve(result).then(value => { if (generations.size > signals.size) watchPrompt(data); return value; });
    }
    return result;
  }

  emitter.emit = dispatch;
  return {
    acquire(id: string) {
      const generation: Generation = { failed: false };
      if (!generations.has(id)) generations.set(id, generation);
      return {
        get failed() { return generation.failed; },
        release() {
          if (generations.get(id) !== generation) return;
          generations.delete(id);
          if (handoff === generation) endHandoff();
          if (generation.signal) signals.delete(generation.signal);
          delete generation.signal;
          releaseUnusedPrompts();
          if (generations.size) return;
          if (emitter.emit === dispatch) {
            if (ownEmit) emitter.emit = emit;
            else Reflect.deleteProperty(emitter, 'emit');
          }
          transport?.release();
          transport = undefined;
          delete owner[DISPATCHER];
        },
      };
    },
  };
}

export function observeGenerationStream(owner: Owner, emitter: unknown, id: string) {
  if (!isHostRecord(emitter) || typeof emitter.emit !== 'function' || typeof owner.fetch !== 'function') return;
  return (owner[DISPATCHER] ??= installDispatcher(owner, emitter as Emitter)).acquire(id);
}
