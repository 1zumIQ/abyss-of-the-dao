import { createRandomHexToken } from './scope';
import { isHostRecord } from './values';

type Generation = {
  failed: boolean;
  messages?: object[];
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
  if (response.status !== 200 || !response.body
    || response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'text/event-stream') return response;

  const decoder = new TextDecoder();
  let frame = '';
  let previousCR = false;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const decoded = decoder.decode(chunk, { stream: true });
      if (decoded) {
        const text = previousCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded;
        previousCR = decoded.endsWith('\r');
        const frames = (frame + text.replace(/\r\n?/gu, '\n')).split('\n\n');
        frame = frames.pop()!;
        for (const complete of frames) {
          const outcome = eventOutcome(complete);
          if (!outcome) continue;
          // Helper can swallow a read error or return accumulated text at EOF.
          // End its reader without forwarding the provider's private error body.
          if (outcome === 'error') generation.failed = true;
          else controller.enqueue(chunk);
          controller.terminate();
          return;
        }
      }
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, response);
}

function installDispatcher(owner: Owner, emitter: Emitter) {
  const generations = new Map<string, Generation>();
  const tokens = new Map<string, Generation>();
  const prepared = new Set<() => void>();
  const delegate = owner.fetch;
  const emit = emitter.emit;
  const ownEmit = Object.hasOwn(emitter, 'emit');
  let starting: Generation | undefined;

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
      if (generation && Array.isArray(property.value)) generation.messages = property.value.filter(isHostRecord);
      return property.value;
    };
    Object.defineProperty(data, 'prompt', {
      configurable: true, enumerable: property.enumerable, get, set(value: unknown) { property.value = value; },
    });
    prepared.add(restore);
  }

  function ownerOf(messages: unknown): Generation | undefined {
    if (!Array.isArray(messages) || !messages.length) return;
    // Native createGenerationParameters filters the array, retaining its message
    // objects. Equal authored text in concurrent generations shares no identity.
    const matches = [...generations.values()].filter(({ messages: prompt }) =>
      prompt?.length === messages.length && prompt.every((message, index) => message === messages[index]));
    return matches.length === 1 ? matches[0] : undefined;
  }

  function mark(settings: Record<string, unknown>, generation: Generation) {
    if (!Object.isExtensible(settings) || 'toJSON' in settings) return;
    const token = 'dy-generation-' + createRandomHexToken(16);
    const unmark = () => {
      if (Object.getOwnPropertyDescriptor(settings, 'toJSON')?.value === envelope) Reflect.deleteProperty(settings, 'toJSON');
      tokens.delete(token);
      delete generation.unmark;
    };
    // Only the outer serialization of this settings object gets an envelope.
    // JSON.stringify serializes the original settings inside it, exactly once.
    function envelope(key: string): unknown {
      return key === '' && owner.fetch === fetch && tokens.has(token) ? { [token]: settings } : settings;
    }
    Object.defineProperty(settings, 'toJSON', { value: envelope, configurable: true });
    tokens.set(token, generation);
    generation.unmark = unmark;
  }

  function dispatch(this: Emitter, event: string, ...args: unknown[]): unknown {
    const data = args[0];
    const generation = event === 'chat_completion_settings_ready' && isHostRecord(data) ? ownerOf(data.messages) : undefined;
    const result = emit.call(this, event, ...args);
    if (event === 'js_generation_started') {
      // Helper does not await this event. Arm after native dispatch returns so
      // a suspended listener cannot associate a later, unrelated prompt.
      starting = typeof data === 'string' ? generations.get(data) : undefined;
      if (starting) queueMicrotask(() => { starting = undefined; });
    } else if (event === 'generate_after_data' && isHostRecord(data)) {
      return Promise.resolve(result).then(value => { if (generations.size) watchPrompt(data); return value; });
    } else if (generation && isHostRecord(data)) {
      // Downstream settings listeners may await, replace messages, or serialize
      // their own copy. Tag only the final object the requesting reader receives.
      return Promise.resolve(result).then(value => {
        if (generation.messages) { delete generation.messages; mark(data, generation); }
        return value;
      });
    }
    return result;
  }

  function fetch(this: Window, ...args: Parameters<typeof delegate>): Promise<Response> {
    const [input, init] = args;
    const body = init?.body;
    const match = typeof body === 'string' && /^\{"(dy-generation-[0-9a-f]{32})":(?=\{)/u.exec(body);
    const generation = match && tokens.get(match[1]!);
    if (!generation || !match || typeof body !== 'string') return delegate.apply(this, args);
    generation.unmark?.();
    const result = delegate.call(this, input, { ...init, body: body.slice(match[0].length, -1) });
    const url = new URL(typeof input === 'string' ? input : 'url' in input ? input.url : input.href, owner.location.href);
    return init?.method?.toUpperCase() === 'POST' && url.protocol === owner.location.protocol
      && url.host === owner.location.host && url.pathname === endpoint
      ? result.then(response => observeResponse(response, generation)) : result;
  }

  emitter.emit = dispatch;
  owner.fetch = fetch;
  return {
    acquire(id: string) {
      const generation: Generation = { failed: false };
      // Helper itself rejects duplicate active IDs. Keep the first call's registration.
      if (!generations.has(id)) generations.set(id, generation);
      return {
        get failed() { return generation.failed; },
        release() {
          if (generations.get(id) !== generation) return;
          generations.delete(id);
          delete generation.messages;
          generation.unmark?.();
          if (generations.size) return;
          for (const restore of prepared) restore();
          if (emitter.emit === dispatch) {
            if (ownEmit) emitter.emit = emit;
            else Reflect.deleteProperty(emitter, 'emit');
          }
          if (owner.fetch === fetch) owner.fetch = delegate;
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
