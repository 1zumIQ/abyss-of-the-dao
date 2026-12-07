import { createRandomHexToken } from './scope';
import { isHostRecord } from './values';

type Generation = {
  id: string;
  failed: boolean;
  unmark?: () => void;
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
  if (isHostRecord(json) && (json.type === 'error' || json.error || json.quota_error || json.detail)) return 'error';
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

function installDispatcher(owner: Owner, emitter: Emitter) {
  const generations = new Map<string, Generation>();
  const prompts = new WeakMap<object, Generation>();
  const tokens = new Map<string, Generation>();
  const delegates = new WeakMap<typeof fetch, typeof fetch>();
  const prefix = 'dy-generation-' + createRandomHexToken(16) + '-';
  const envelopePattern = new RegExp('^\\{"' + prefix + '(\\d+)":(?=\\{)', 'u');
  let sequence = 0;
  const prepared = new Set<() => void>();
  const emit = emitter.emit;
  const ownEmit = Object.hasOwn(emitter, 'emit');
  let starting: Generation | undefined;
  let front: typeof fetch | undefined;
  let releaseFetch: (() => void) | undefined;

  // Helper reads this exact object's prompt synchronously after emitting
  // js_generation_started. Other extensions can edit it during generate_after_data.
  function watchPrompt(data: Record<string, unknown>) {
    const property = Object.getOwnPropertyDescriptor(data, 'prompt');
    if (!property?.configurable || !property.writable || !Array.isArray(property.value)) return;
    const restore = () => {
      if (Object.getOwnPropertyDescriptor(data, 'prompt')?.get === get) Object.defineProperty(data, 'prompt', property);
      prepared.delete(restore);
    };
    const get = (): unknown => {
      const generation = starting;
      starting = undefined;
      restore();
      const messages: unknown = property.value;
      if (!generation || !Array.isArray(messages)) return messages;
      // Native filter and DeepSeek flatMap preserve the array species even
      // when they copy or remove every message. Keep the authored objects intact.
      const HostArray = messages.constructor as ArrayConstructor;
      class Prompt extends HostArray<unknown> {}
      prompts.set(Prompt.prototype, generation);
      return Prompt.from(messages);
    };
    Object.defineProperty(data, 'prompt', {
      configurable: true, enumerable: property.enumerable, get, set(value: unknown) { property.value = value; },
    });
    prepared.add(restore);
  }

  function reserve(messages: unknown): Generation | undefined {
    if (!Array.isArray(messages)) return;
    const prototype = Reflect.getPrototypeOf(messages);
    if (!prototype) return;
    const generation = prompts.get(prototype);
    if (!generation) return;
    prompts.delete(prototype);
    // Settings listeners see the host's ordinary normalized array. A nested
    // settings event cannot borrow this invocation, even if it reuses that array.
    Object.setPrototypeOf(messages, Reflect.getPrototypeOf(prototype));
    return generation;
  }

  function mark(settings: Record<string, unknown>, generation: Generation) {
    if (!Object.isExtensible(settings) || 'toJSON' in settings) return;
    interceptFetch();
    const token = String(++sequence);
    const unmark = () => {
      if (Object.getOwnPropertyDescriptor(settings, 'toJSON')?.value === envelope) Reflect.deleteProperty(settings, 'toJSON');
      tokens.delete(token);
      delete generation.unmark;
    };
    // Only the outer serialization of this settings object gets an envelope.
    // JSON.stringify serializes the original settings inside it, exactly once.
    function envelope(key: string): unknown {
      return key === '' && owner.fetch === front && settings.stream === true ? { [prefix + token]: settings } : settings;
    }
    Object.defineProperty(settings, 'toJSON', { value: envelope, configurable: true });
    tokens.set(token, generation);
    generation.unmark = unmark;
  }

  function dispatch(this: Emitter, event: string, ...args: unknown[]): unknown {
    const data = args[0];
    const generation = event === 'chat_completion_settings_ready' && isHostRecord(data) ? reserve(data.messages) : undefined;
    const result = emit.call(this, event, ...args);
    if (event === 'js_generation_started') {
      // Helper does not await this event. Arm after native dispatch returns so
      // a suspended listener cannot associate a later, unrelated prompt.
      starting = typeof data === 'string' ? generations.get(data) : undefined;
      if (starting) queueMicrotask(() => { starting = undefined; });
    } else if (event === 'generate_after_data' && args[1] !== true && isHostRecord(data)) {
      return Promise.resolve(result).then(value => { if (generations.size) watchPrompt(data); return value; });
    } else if (generation && isHostRecord(data)) {
      // Downstream settings listeners may await, replace messages, or serialize
      // their own copy. Tag only the final object the requesting reader receives.
      return Promise.resolve(result).then(value => {
        if (generations.get(generation.id) === generation) mark(data, generation);
        return value;
      });
    }
    return result;
  }

  function wrap(delegate: typeof fetch): typeof fetch {
    const wrapped: typeof fetch = function (this: Window, ...args) {
      const [input, init] = args;
      const body = init?.body;
      const match = typeof body === 'string' && envelopePattern.exec(body);
      if (!match || typeof body !== 'string') return delegate.apply(this, args);
      const clean = { ...init, body: body.slice(match[0].length, -1) };
      const generation = tokens.get(match[1]!);
      if (!generation || init?.method?.toUpperCase() !== 'POST') return delegate.call(this, input, clean);
      const url = new URL(typeof input === 'string' ? input : 'url' in input ? input.url : input.href, owner.location.href);
      if (url.protocol !== owner.location.protocol || url.host !== owner.location.host || url.pathname !== endpoint) {
        return delegate.call(this, input, clean);
      }
      generation.unmark?.();
      return delegate.call(this, input, clean).then(response => observeResponse(response, generation));
    };
    delegates.set(wrapped, delegate);
    return wrapped;
  }

  // Use the fetch installed by the final settings listener. If another
  // extension wraps it before submission, unwrap the body ahead of that layer too.
  function interceptFetch() {
    const originalFetch = owner.fetch;
    if (front === originalFetch) return;
    const property = Object.getOwnPropertyDescriptor(owner, 'fetch');
    let delegate = originalFetch;
    front = wrap(delegate);
    const getFetch = () => front;
    Object.defineProperty(owner, 'fetch', {
      configurable: true, enumerable: property?.enumerable, get: getFetch,
      set(next: typeof fetch) { delegate = delegates.get(next) ?? next; front = wrap(delegate); },
    });
    releaseFetch = () => {
      if (Object.getOwnPropertyDescriptor(owner, 'fetch')?.get !== getFetch) return;
      if (property) Object.defineProperty(owner, 'fetch', property);
      else Reflect.deleteProperty(owner, 'fetch');
      if (delegate !== originalFetch) owner.fetch = delegate;
    };
  }
  emitter.emit = dispatch;
  return {
    acquire(id: string) {
      const generation: Generation = { id, failed: false };
      // Helper itself rejects duplicate active IDs. Keep the first call's registration.
      if (!generations.has(id)) generations.set(id, generation);
      return {
        get failed() { return generation.failed; },
        release() {
          if (generations.get(id) !== generation) return;
          generations.delete(id);
          generation.unmark?.();
          if (generations.size) return;
          for (const restore of prepared) restore();
          if (emitter.emit === dispatch) {
            if (ownEmit) emitter.emit = emit;
            else Reflect.deleteProperty(emitter, 'emit');
          }
          releaseFetch?.();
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
