/**
 * How long a rejected request was pending and whether the page fired
 * `pagehide` meanwhile, which separates document teardown, such as a reload
 * while a slow request is pending, from transport loss.
 */
export type RequestLifetimeFacts = Readonly<{ elapsedMs: number; pageHidden: boolean }>;

export type ObservedRequest<Value> =
  | Readonly<{ status: 'fulfilled'; value: Value }>
  | Readonly<{ status: 'rejected'; reason: unknown; lifetime: RequestLifetimeFacts }>;

/**
 * Awaits one request and observes `pagehide` only while it is pending. A
 * rejection keeps its original reason; the caller decides what it means.
 */
export async function observeRequestLifetime<Value>(
  request: () => Promise<Value>,
): Promise<ObservedRequest<Value>> {
  const startedAt = performance.now();
  let pageHidden = false;
  const onPageHide = () => {
    pageHidden = true;
  };
  globalThis.addEventListener?.('pagehide', onPageHide);
  try {
    return { status: 'fulfilled', value: await request() };
  } catch (reason) {
    return {
      status: 'rejected',
      reason,
      lifetime: { elapsedMs: Math.round(performance.now() - startedAt), pageHidden },
    };
  } finally {
    globalThis.removeEventListener?.('pagehide', onPageHide);
  }
}
