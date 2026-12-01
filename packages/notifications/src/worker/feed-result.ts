import 'server-only';

/** Only the envelope data crosses the service binding. The Feed RPC disposer belongs to this hop. */
export async function forwardFeedResult(call: Promise<object>): Promise<object> {
  const result = await call;
  try {
    return structuredClone(result);
  } finally {
    const dispose = Symbol.dispose in result ? result[Symbol.dispose] : undefined;
    if (typeof dispose === 'function') dispose.call(result);
  }
}
