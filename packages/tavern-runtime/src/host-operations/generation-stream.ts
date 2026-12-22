import { isHostRecord } from './values';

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

function observeResponse(response: Response, onError: () => void): Response {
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
      // Tavern still reads every byte: its own error notice names the provider's reason.
      controller.enqueue(chunk);
      const decoded = decoder.decode(chunk, { stream: true });
      if (!decoded) return;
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
        if (outcome === 'error') onError();
        // Nothing after an error or the end marker belongs to the reply, even on an open socket.
        controller.terminate();
        return;
      }
      trailingLF = last.endsWith('\n') ? '\n' : '';
      if (last.length > trailingLF.length) fragments.push(last.slice(0, last.length - trailingLF.length));
    },
  }));
  return new Response(body, response);
}

/**
 * Watches the model streams whose request carries a signal `owns` accepts.
 * SillyTavern shows an error frame as a notice, then finishes the reply with
 * the text it already had, so only the stream can tell that reply is partial.
 * `onRequest` runs just before such a request is sent, while its signal can
 * still prevent it.
 */
export function observeGenerationStreams(owner: Window, owns: (signal: AbortSignal) => boolean, onRequest: () => void) {
  let failed = false;
  let live = true;
  const delegate = owner.fetch;
  // Extensions may keep this function in their own fetch wrapper; once released it only forwards.
  const forward: typeof fetch = function (this: Window, ...args) {
    const signal = args[1]?.signal;
    if (!live || !signal || !owns(signal)) return delegate.apply(this, args);
    onRequest();
    return delegate.apply(this, args).then((response) => observeResponse(response, () => { failed = true; }));
  };
  try { owner.fetch = forward; }
  // A fetch binding the page locked leaves the request unobserved, as in Tavern's own chat.
  catch { live = false; }
  return {
    get failed() { return failed; },
    release() {
      live = false;
      if (owner.fetch === forward) owner.fetch = delegate;
    },
  };
}
